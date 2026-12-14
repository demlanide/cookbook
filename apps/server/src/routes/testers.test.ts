import { describe, expect, it } from 'vitest';

import { createApp } from '../app';
import { createAdmin } from '../admin/auth';
import { openDb } from '../db';
import { acceptsMail, isDisposable, strictEmail, type MailResolver } from './testers';

const dnsError = (code: string) => Object.assign(new Error(code), { code });

/** example.com and friends take mail; nowhere.example doesn't exist; slow.example times out. */
const fakeDns: MailResolver = {
  resolveMx: async (d: string) => {
    if (d === 'nowhere.example') throw dnsError('ENOTFOUND');
    if (d === 'slow.example') throw dnsError('ETIMEOUT');
    if (d === 'nomail.example') return [{ exchange: '', priority: 0 }];
    if (d === 'aonly.example' || d === 'parked.example') throw dnsError('ENODATA');
    return [{ exchange: `mx.${d}`, priority: 10 }];
  },
  resolve4: (async (d: string) => {
    if (d === 'aonly.example') return ['192.0.2.1'];
    throw dnsError('ENODATA');
  }) as MailResolver['resolve4'],
  resolve6: (async () => {
    throw dnsError('ENODATA');
  }) as MailResolver['resolve6'],
};

function setup() {
  const db = openDb(':memory:');
  const sent: { to: string; subject: string; text: string }[] = [];
  const app = createApp({
    db,
    sendEmail: async (to, subject, text) => {
      sent.push({ to, subject, text });
    },
    mailResolver: fakeDns,
    fetchCover: async () => null,
  });
  let n = 0;
  // Each request from its own address unless a test says otherwise, so the per-address limit stays out of the way.
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.request(path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': 'Mozilla/5.0 (Linux; Android 15) Mobile',
        'x-forwarded-for': `198.51.100.${++n}`,
        ...headers,
      },
      body: JSON.stringify(body),
    });
  const json = async (res: Response) => (await res.json()) as { ok: boolean; error?: string; already?: boolean };
  const codeIn = (text: string) => text.match(/\b(\d{6})\b/)![1];
  const row = (email: string) =>
    db.prepare('SELECT * FROM android_testers WHERE email = ?').get(email) as Record<string, unknown> | undefined;
  return { app, db, sent, post, json, codeIn, row };
}

describe('Android tester sign-up', () => {
  it('emails a code, verifies it once and sends one confirmation', async () => {
    const { sent, post, json, codeIn, row } = setup();
    const res = await post(
      '/testers/request',
      { email: ' Cook@Example.com ', placement: 'hero', utm_source: 'meta', visitor_id: 'abcdef123456' },
      { 'cf-ipcountry': 'us' },
    );
    expect(await json(res)).toEqual({ ok: true, email: 'cook@example.com' });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('cook@example.com');
    const code = codeIn(sent[0].text);
    expect(row('cook@example.com')).toMatchObject({
      status: 'pending',
      placement: 'hero',
      utm_source: 'meta',
      country: 'US',
      device: 'mobile',
      visitor_id: 'abcdef123456',
    });
    expect(row('cook@example.com')!.code_hash).not.toContain(code);

    const wrong = await post('/testers/verify', {
      email: 'cook@example.com',
      code: code === '000000' ? '111111' : '000000',
    });
    expect(wrong.status).toBe(400);
    expect((await json(wrong)).error).toBe('wrong_code');

    const ok = await post('/testers/verify', {
      email: 'COOK@example.com',
      code: ` ${code.slice(0, 3)} ${code.slice(3)} `,
    });
    expect(await json(ok)).toEqual({ ok: true, email: 'cook@example.com' });
    expect(row('cook@example.com')).toMatchObject({ status: 'verified', code_hash: null, premium_granted_at: null });
    expect(sent).toHaveLength(2);
    expect(sent[1].text).toContain('Google Play invite');
    expect(sent[1].text).toContain('first month of Premium');

    const again = await post('/testers/verify', { email: 'cook@example.com', code });
    expect(await json(again)).toMatchObject({ ok: true, already: true });
    const asked = await post('/testers/request', { email: 'cook@example.com' });
    expect(await json(asked)).toMatchObject({ ok: true, already: true });
    expect(sent).toHaveLength(2);
  });

  it('turns away bad, throwaway and undeliverable addresses before sending', async () => {
    const { sent, post, json } = setup();
    const err = async (email: string) => (await json(await post('/testers/request', { email }))).error;
    expect(await err('nope')).toBe('invalid_email');
    expect(await err('a..b@example.com')).toBe('invalid_email');
    expect(await err('cook@example')).toBe('invalid_email');
    expect(await err('cook@-bad.example.com')).toBe('invalid_email');
    expect(await err('cook@mailinator.com')).toBe('disposable');
    expect(await err('cook@mail.yopmail.com')).toBe('disposable');
    expect(await err('cook@nowhere.example')).toBe('no_mail');
    expect(await err('cook@nomail.example')).toBe('no_mail');
    expect(await err('cook@parked.example')).toBe('no_mail');
    expect(sent).toHaveLength(0);
    // No MX but an A record takes mail; a lookup that times out lets the person through.
    expect((await json(await post('/testers/request', { email: 'cook@aonly.example' }))).ok).toBe(true);
    expect((await json(await post('/testers/request', { email: 'cook@slow.example' }))).ok).toBe(true);
  });

  it('refuses a resend within 30 seconds and too many requests from one address', async () => {
    const { post, json } = setup();
    expect((await json(await post('/testers/request', { email: 'a@example.com' }))).ok).toBe(true);
    const soon = await post('/testers/request', { email: 'a@example.com' });
    expect(soon.status).toBe(429);
    expect((await json(soon)).error).toBe('too_soon');
    const ip = { 'x-forwarded-for': '203.0.113.7' };
    for (let i = 0; i < 10; i++) await post('/testers/request', { email: `p${i}@example.com` }, ip);
    const many = await post('/testers/request', { email: 'p10@example.com' }, ip);
    expect((await json(many)).error).toBe('too_many');
  });

  it('expires a code after five wrong tries', async () => {
    const { sent, post, json, codeIn } = setup();
    await post('/testers/request', { email: 'a@example.com' });
    const right = codeIn(sent[0].text);
    const wrong = right === '123456' ? '654321' : '123456';
    for (let i = 0; i < 5; i++) await post('/testers/verify', { email: 'a@example.com', code: wrong });
    expect((await json(await post('/testers/verify', { email: 'a@example.com', code: right }))).error).toBe('expired');
    expect((await json(await post('/testers/verify', { email: 'b@example.com', code: right }))).error).toBe('expired');
  });

  it('ignores bots', async () => {
    const { sent, post, row } = setup();
    const res = await post('/testers/request', { email: 'a@example.com' }, { 'user-agent': 'curl/8.0' });
    expect(res.status).toBe(204);
    expect(sent).toHaveLength(0);
    expect(row('a@example.com')).toBeUndefined();
  });

  it('lists testers in the admin, records contact and Premium by hand, and exports CSV', async () => {
    const { app, db, sent, post, codeIn } = setup();
    for (const email of ['first@example.com', 'second@example.com']) {
      await post('/testers/request', { email, placement: 'cta' });
      await post('/testers/verify', { email, code: codeIn(sent.at(-1)!.text) });
    }
    await post('/testers/request', { email: 'pending@example.com' });
    createAdmin(db, { name: 'Alex', role: 'owner', password: 'correct horse battery' });
    createAdmin(db, { name: 'Sam', role: 'analyst', password: 'numbers only please' });
    const login = async (password: string) => {
      const res = await app.request('/admin/login', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ password }).toString(),
      });
      return res.headers.get('set-cookie')!.split(';')[0];
    };
    const cookie = await login('correct horse battery');
    const list = (await (await app.request('/admin/v1/testers', { headers: { cookie } })).json()) as {
      testers: { email: string }[];
    };
    expect(list.testers.map((t) => t.email)).toEqual([
      'second@example.com',
      'first@example.com',
      'pending@example.com',
    ]);
    const page = await (await app.request('/admin/testers', { headers: { cookie } })).text();
    expect(page).toContain('Android testers');
    expect(page).toContain('second@example.com');

    const mark = (form: Record<string, string>) =>
      app.request('/admin/testers/mark', {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(form).toString(),
      });
    await mark({ email: 'first@example.com', mark: 'contacted', on: '1' });
    await mark({ email: 'first@example.com', mark: 'premium', on: '1' });
    const t = db
      .prepare(`SELECT contacted_at, premium_granted_at FROM android_testers WHERE email = 'first@example.com'`)
      .get() as {
      contacted_at: string | null;
      premium_granted_at: string | null;
    };
    expect(t.contacted_at).toBeTruthy();
    expect(t.premium_granted_at).toBeTruthy();
    // Only a timestamp: no account or subscription is touched.
    expect((db.prepare('SELECT count(*) AS n FROM subscriptions').get() as { n: number }).n).toBe(0);
    await mark({ email: 'first@example.com', mark: 'contacted', on: '0' });
    expect(
      (
        db.prepare(`SELECT contacted_at FROM android_testers WHERE email = 'first@example.com'`).get() as {
          contacted_at: null;
        }
      ).contacted_at,
    ).toBeNull();
    const audited = db.prepare(`SELECT action FROM audit_log WHERE object_type = 'android_tester' ORDER BY id`).all();
    expect(audited).toEqual([
      { action: 'tester_contacted_set' },
      { action: 'tester_premium_set' },
      { action: 'tester_contacted_cleared' },
    ]);

    const csv = await app.request('/admin/v1/testers/export.csv?status=verified', { headers: { cookie } });
    expect(csv.headers.get('content-type')).toContain('text/csv');
    const lines = (await csv.text()).trim().split('\r\n');
    expect(lines[0]).toContain('"email","status","verified"');
    expect(lines).toHaveLength(3);

    const analyst = await login('numbers only please');
    expect((await app.request('/admin/testers', { headers: { cookie: analyst } })).status).toBe(403);
    expect((await app.request('/admin/v1/testers/export.csv', { headers: { cookie: analyst } })).status).toBe(403);
  });
});

describe('tester address checks', () => {
  it('reads addresses strictly', () => {
    expect(strictEmail('first.last+android@sub.example.co.uk')).toBe(true);
    expect(strictEmail('.dot@example.com')).toBe(false);
    expect(strictEmail('cook@example.c')).toBe(false);
    expect(strictEmail('cook@[192.0.2.1]')).toBe(false);
    expect(isDisposable('guerrillamail.com')).toBe(true);
    expect(isDisposable('gmail.com')).toBe(false);
  });

  it('lets people through when DNS never answers', async () => {
    const hanging: MailResolver = {
      resolveMx: () => new Promise(() => {}),
      resolve4: (() => new Promise(() => {})) as MailResolver['resolve4'],
      resolve6: (() => new Promise(() => {})) as MailResolver['resolve6'],
    };
    expect(await acceptsMail('example.com', hanging, 20)).toBe(true);
  });
});
