import { Resolver } from 'node:dns/promises';

import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';

import { clientIp } from '../admin/auth';
import {
  AuthError,
  CODE_TTL_MS,
  codeMatches,
  hashCode,
  MAX_ATTEMPTS,
  newCode,
  normalizeEmail,
  sentTooSoon,
} from '../auth';
import { nowIso, type Db } from '../db';
import { testerCodeEmail, testerWelcomeEmail, type SendEmail } from '../email';
import { BOT, country, deviceOf } from './landing';

/** The part of node:dns/promises' Resolver the check needs. */
export type MailResolver = Pick<Resolver, 'resolveMx' | 'resolve4' | 'resolve6'>;

const liveResolver = () => new Resolver({ timeout: 2500, tries: 1 });

/** Throwaway inboxes: a tester has to be someone we can write to later. */
const DISPOSABLE = new Set([
  '10minutemail.com',
  '10minutemail.net',
  '1secmail.com',
  '1secmail.net',
  '1secmail.org',
  'burnermail.io',
  'discard.email',
  'dispostable.com',
  'emailfake.com',
  'emailondeck.com',
  'fakeinbox.com',
  'generator.email',
  'getairmail.com',
  'getnada.com',
  'grr.la',
  'guerrillamail.biz',
  'guerrillamail.com',
  'guerrillamail.de',
  'guerrillamail.info',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamailblock.com',
  'harakirimail.com',
  'inboxkitten.com',
  'mail.gw',
  'mail.tm',
  'mailcatch.com',
  'maildrop.cc',
  'mailinator.com',
  'mailinator.net',
  'mailnesia.com',
  'mailpoof.com',
  'mintemail.com',
  'minuteinbox.com',
  'moakt.com',
  'mohmal.com',
  'mytemp.email',
  'nada.email',
  'pokemail.net',
  'sharklasers.com',
  'spam4.me',
  'spamgourmet.com',
  'temp-mail.io',
  'temp-mail.org',
  'tempail.com',
  'tempmail.com',
  'tempmail.net',
  'tempmailo.com',
  'tempr.email',
  'throwawaymail.com',
  'tmpmail.net',
  'tmpmail.org',
  'trashmail.com',
  'trashmail.de',
  'trashmail.net',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
]);

export function isDisposable(domain: string): boolean {
  for (let d = domain; d.includes('.'); d = d.slice(d.indexOf('.') + 1)) if (DISPOSABLE.has(d)) return true;
  return false;
}

/** Stricter than normalizeEmail: a plain dot-atom address at a real-looking host name. */
export function strictEmail(email: string): boolean {
  const at = email.lastIndexOf('@');
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (at < 1 || local.length > 64 || domain.length > 253) return false;
  if (!/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(local)) return false;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  if (!labels.every((l) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l))) return false;
  return /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(labels[labels.length - 1]);
}

const dnsCode = (err: unknown) => (err as { code?: string } | null)?.code;
/** The name doesn't exist, or exists without that kind of record. Anything else (timeouts) is no answer. */
const missing = (err: unknown) => dnsCode(err) === 'ENOTFOUND' || dnsCode(err) === 'ENODATA';

/**
 * Whether the domain can take mail: an MX record, or with none an A/AAAA record (RFC 5321 5.1).
 * A null MX (RFC 7505) or a name that doesn't exist says no; a lookup that fails any other way says
 * yes, so a slow DNS server never turns a real person away.
 */
export async function acceptsMail(domain: string, dns: MailResolver, timeoutMs = 4000): Promise<boolean> {
  const check = async () => {
    try {
      const mx = await dns.resolveMx(domain);
      if (mx.length) return !mx.every((r) => r.exchange === '' || r.exchange === '.');
    } catch (err) {
      if (dnsCode(err) === 'ENOTFOUND') return false;
      if (!missing(err)) return true;
    }
    for (const lookup of [() => dns.resolve4(domain), () => dns.resolve6(domain)]) {
      try {
        if ((await lookup()).length) return true;
      } catch (err) {
        if (!missing(err)) return true;
      }
    }
    return false;
  };
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(true), timeoutMs)));
  try {
    return await Promise.race([check(), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Requests per address and window, kept in memory: a restart forgets them, which is fine for this. */
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; since: number }>();
  return (key: string, now = Date.now()) => {
    const h = hits.get(key);
    if (!h || now - h.since > windowMs) {
      if (hits.size > 10_000) hits.clear();
      hits.set(key, { n: 1, since: now });
      return true;
    }
    h.n++;
    return h.n <= max;
  };
}

const id = z.string().regex(/^[A-Za-z0-9_-]{6,64}$/);
const optional = <T extends z.ZodType>(t: T) => t.optional().catch(undefined);
const utm = optional(z.string().max(100));
const RequestBody = z.object({
  email: z.string().max(300),
  placement: optional(z.string().regex(/^[a-z_]{2,20}$/)),
  utm_source: utm,
  utm_medium: utm,
  utm_campaign: utm,
  utm_content: utm,
  visitor_id: optional(id),
  session_id: optional(id),
});
const VerifyBody = z.object({ email: z.string().max(300), code: z.string().max(20) });

type TesterRow = {
  email: string;
  status: 'pending' | 'verified';
  code_hash: string | null;
  sent_at: string | null;
  expires_at: string | null;
  attempts: number;
};

export type TesterDeps = {
  db: Db;
  sendEmail: SendEmail;
  /** DNS for the mail-domain check; tests pass a fake. */
  resolver?: MailResolver;
};

const fail = (c: Context, status: 400 | 429 | 502, error: string, message: string) =>
  c.json({ ok: false, error, message }, status);

/**
 * Android tester sign-up from the landing page (Caddy sends /testers/* here). POST /testers/request
 * emails a 6-digit code; POST /testers/verify checks it and puts the address on the list. Nothing is
 * granted or sent from Play: the team does that by hand from Admin › Android testers.
 */
export function testerRoutes({ db, sendEmail, resolver }: TesterDeps) {
  const r = new Hono();
  const dns = resolver ?? liveResolver();
  const requestsFrom = limiter(10, 60 * 60_000);
  const triesFrom = limiter(30, 60 * 60_000);
  const get = (email: string) =>
    db.prepare('SELECT * FROM android_testers WHERE email = ?').get(email) as TesterRow | undefined;

  r.post('/testers/request', bodyLimit({ maxSize: 4 * 1024 }), async (c) => {
    if (BOT.test(c.req.header('user-agent') ?? '')) return c.body(null, 204);
    const body = RequestBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return fail(c, 400, 'invalid_email', 'Enter your email address.');
    if (!requestsFrom(clientIp(c)))
      return fail(c, 429, 'too_many', 'That’s a lot of codes from one place. Try again in an hour.');
    let email: string;
    try {
      email = normalizeEmail(body.data.email);
    } catch (err) {
      if (err instanceof AuthError) return fail(c, 400, 'invalid_email', err.message);
      throw err;
    }
    if (!strictEmail(email)) return fail(c, 400, 'invalid_email', 'That doesn’t look like an email address');
    const domain = email.slice(email.lastIndexOf('@') + 1);
    if (isDisposable(domain))
      return fail(
        c,
        400,
        'disposable',
        'Use the email you’ll keep, not a temporary inbox, so your invite reaches you.',
      );
    const prev = get(email);
    if (prev?.status === 'verified') return c.json({ ok: true, email, already: true });
    if (sentTooSoon(prev?.sent_at))
      return fail(c, 429, 'too_soon', 'We just sent a code. Wait a few seconds before asking for another.');
    if (!(await acceptsMail(domain, dns)))
      return fail(c, 400, 'no_mail', 'That email address can’t get mail. Check it for a typo.');

    const code = newCode();
    const now = Date.now();
    const d = body.data;
    db.prepare(
      `INSERT INTO android_testers (email, status, code_hash, sent_at, expires_at, attempts, placement, utm_source,
         utm_medium, utm_campaign, utm_content, country, device, visitor_id, session_id, created_at)
       VALUES (?, 'pending', ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (email) DO UPDATE SET code_hash = excluded.code_hash, sent_at = excluded.sent_at,
         expires_at = excluded.expires_at, attempts = 0,
         placement = coalesce(placement, excluded.placement), utm_source = coalesce(utm_source, excluded.utm_source),
         utm_medium = coalesce(utm_medium, excluded.utm_medium), utm_campaign = coalesce(utm_campaign, excluded.utm_campaign),
         utm_content = coalesce(utm_content, excluded.utm_content), country = coalesce(country, excluded.country),
         visitor_id = coalesce(visitor_id, excluded.visitor_id), session_id = coalesce(session_id, excluded.session_id)`,
    ).run(
      email,
      hashCode(email, code),
      new Date(now).toISOString(),
      new Date(now + CODE_TTL_MS).toISOString(),
      d.placement ?? null,
      d.utm_source || null,
      d.utm_medium || null,
      d.utm_campaign || null,
      d.utm_content || null,
      country(c),
      deviceOf(c.req.header('user-agent') ?? ''),
      d.visitor_id ?? null,
      d.session_id ?? null,
      nowIso(),
    );
    const mail = testerCodeEmail(code);
    try {
      await sendEmail(email, mail.subject, mail.text);
    } catch (err) {
      console.error('tester code email failed', err instanceof Error ? err.message : err);
      // Not sent, so asking again right away is fine.
      db.prepare('UPDATE android_testers SET sent_at = NULL WHERE email = ?').run(email);
      return fail(c, 502, 'send_failed', 'We couldn’t send the email. Try again in a moment.');
    }
    return c.json({ ok: true, email });
  });

  r.post('/testers/verify', bodyLimit({ maxSize: 4 * 1024 }), async (c) => {
    const body = VerifyBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return fail(c, 400, 'wrong_code', 'Enter the 6-digit code from the email.');
    if (!triesFrom(clientIp(c))) return fail(c, 429, 'too_many', 'Too many tries. Try again in an hour.');
    let email: string;
    try {
      email = normalizeEmail(body.data.email);
    } catch (err) {
      if (err instanceof AuthError) return fail(c, 400, 'invalid_email', err.message);
      throw err;
    }
    const row = get(email);
    if (row?.status === 'verified') return c.json({ ok: true, email, already: true });
    if (!row?.code_hash || !row.expires_at || Date.parse(row.expires_at) < Date.now() || row.attempts >= MAX_ATTEMPTS)
      return fail(c, 400, 'expired', 'That code has expired. Ask for a new one.');
    if (!codeMatches(row.code_hash, email, body.data.code.replace(/\s/g, ''))) {
      db.prepare('UPDATE android_testers SET attempts = attempts + 1 WHERE email = ?').run(email);
      return fail(c, 400, 'wrong_code', 'That code isn’t right. Check the latest email from Dinner Shelf.');
    }
    db.prepare(
      `UPDATE android_testers SET status = 'verified', verified_at = ?, code_hash = NULL, expires_at = NULL
       WHERE email = ?`,
    ).run(nowIso(), email);
    const mail = testerWelcomeEmail();
    await sendEmail(email, mail.subject, mail.text).catch((err) =>
      console.error('tester welcome email failed', err instanceof Error ? err.message : err),
    );
    return c.json({ ok: true, email });
  });

  return r;
}
