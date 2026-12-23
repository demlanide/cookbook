import { createHash, createHmac } from 'node:crypto';

import { CODE_TTL_MS } from './auth';
import { signInTexts } from './languages';

export type SendOptions = {
  replyTo?: string;
  /** Sender instead of DS_EMAIL_FROM, e.g. `Dinner Shelf <support@dinnershelf.com>` for a reply from the admin inbox. */
  from?: string;
  /** Extra headers (In-Reply-To, References), at most 15. */
  headers?: Record<string, string>;
};
/** Sends a plain-text email; resolves to SES's message id (nothing when it was only logged). */
export type SendEmail = (to: string, subject: string, text: string, opts?: SendOptions) => Promise<string | void>;

/** Where creators and rights holders write (the creators page and the claim emails name it); replies to claim emails land here. */
export const creatorsEmail = () => process.env.DS_CREATORS_EMAIL ?? 'creators@dinnershelf.com';

/** Amazon SES is set up: AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY (AWS_REGION optional). */
export const emailConfigured = () => !!(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY);

/**
 * Sends through Amazon SES. Without AWS keys (development) the email is printed to the server log,
 * so sign-in works with no mail provider.
 */
export const sendEmail: SendEmail = async (to, subject, text, opts) => {
  if (!emailConfigured()) {
    console.log(
      `\n[email to ${to}${opts?.from ? ` from ${opts.from}` : ''}${opts?.replyTo ? `, reply to ${opts.replyTo}` : ''}] ${subject}\n${text}\n`,
    );
    return;
  }
  const region = process.env.AWS_REGION ?? 'us-east-2';
  const headers = Object.entries(opts?.headers ?? {}).map(([Name, Value]) => ({ Name, Value }));
  const body = JSON.stringify({
    FromEmailAddress: opts?.from ?? process.env.DS_EMAIL_FROM ?? 'Dinner Shelf <hello@dinnershelf.com>',
    Destination: { ToAddresses: [to] },
    ...(opts?.replyTo ? { ReplyToAddresses: [opts.replyTo] } : {}),
    Content: {
      Simple: {
        Subject: { Data: subject, Charset: 'UTF-8' },
        Body: { Text: { Data: text, Charset: 'UTF-8' } },
        ...(headers.length ? { Headers: headers } : {}),
      },
    },
  });
  const url = new URL(`https://email.${region}.amazonaws.com/v2/email/outbound-emails`);
  const signed = signAws({
    method: 'POST',
    url,
    body,
    headers: { 'content-type': 'application/json' },
    region,
    service: 'ses',
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
  });
  const res = await fetch(url, { method: 'POST', headers: signed, body, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`SES answered ${res.status}: ${await res.text()}`);
  return ((await res.json().catch(() => ({}))) as { MessageId?: string }).MessageId;
};

/** AWS keys and region for the other AWS calls (S3 for the inbox). */
export const awsCreds = () => ({
  region: process.env.AWS_REGION ?? 'us-east-2',
  accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
});

const sha256 = (data: string) => createHash('sha256').update(data, 'utf8').digest('hex');
const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data, 'utf8').digest();

/**
 * AWS Signature Version 4 for one request: returns the headers to send (the given ones plus host,
 * x-amz-date and authorization). Small enough to keep instead of the AWS SDK.
 */
export function signAws(r: {
  method: string;
  url: URL;
  body: string;
  headers: Record<string, string>;
  region: string;
  service: string;
  accessKeyId: string;
  secretAccessKey: string;
  now?: Date;
}): Record<string, string> {
  const amzDate = (r.now ?? new Date()).toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const all: Record<string, string> = { ...r.headers, host: r.url.host, 'x-amz-date': amzDate };
  const names = Object.keys(all)
    .map((k) => k.toLowerCase())
    .sort();
  const lower = Object.fromEntries(Object.entries(all).map(([k, v]) => [k.toLowerCase(), v.trim()]));
  const signedHeaders = names.join(';');
  const query = [...r.url.searchParams.entries()]
    .map(([k, v]) => [encodeURIComponent(k), encodeURIComponent(v)])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const canonical = [
    r.method,
    r.url.pathname || '/',
    query,
    names.map((n) => `${n}:${lower[n]}\n`).join(''),
    signedHeaders,
    sha256(r.body),
  ].join('\n');
  const scope = `${day}/${r.region}/${r.service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${r.secretAccessKey}`, day), r.region), r.service), 'aws4_request');
  const signature = createHmac('sha256', key).update(toSign, 'utf8').digest('hex');
  return {
    ...all,
    authorization: `AWS4-HMAC-SHA256 Credential=${r.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

export function signInEmail(code: string, lang?: string | null) {
  const [subject, ...lines] = signInTexts(lang).map((x) =>
    x.replace('{code}', code).replace('{minutes}', String(CODE_TTL_MS / 60_000)),
  );
  return { subject, text: lines.join('\n\n') };
}

export function testerCodeEmail(code: string) {
  const minutes = CODE_TTL_MS / 60_000;
  return {
    subject: `${code} is your Dinner Shelf code`,
    text:
      `Your code to join the Dinner Shelf Android testers is ${code}.\n\n` +
      `It works for ${minutes} minutes. If you didn’t ask for it, ignore this email.`,
  };
}

/** After an Android tester confirms their address. The invite and the free month are sent by hand. */
export function testerWelcomeEmail() {
  return {
    subject: 'You’re on the Dinner Shelf Android tester list',
    text:
      `Hi,\n\nThanks for confirming your email. You’re on the Dinner Shelf Android tester list.\n\n` +
      `We’ll email you your Google Play invite personally, to this address. Your first month of Premium is on us.\n\n` +
      `The Dinner Shelf team`,
  };
}

export type ClaimEmailKind =
  | 'received'
  | 'in_review'
  | 'ask_proof'
  | 'offer_credit'
  | 'reopened'
  | 'removed'
  | 'credited'
  | 'page_created'
  | 'rejected';

/** What the claimant asked for, in their words: “…You asked us to remove it from Dinner Shelf.” */
const ASKED: Record<'remove' | 'fix' | 'claim', (creditTo: string | null) => string> = {
  remove: () => 'take it down from Dinner Shelf',
  fix: (to) => (to ? `credit it to ${to}` : 'fix who it’s credited to'),
  claim: () => 'mark it, and your other recipes here, as yours',
};

/**
 * What the person behind a creator claim gets: when it arrives and when its status changes (A6).
 * Plain, short, and always with the reference so a reply finds the claim.
 */
export function claimEmail(
  kind: ClaimEmailKind,
  d: {
    ref: string;
    recipe: string;
    code: string;
    note?: string | null;
    asked?: { action: 'remove' | 'fix' | 'claim'; creditTo: string | null };
  },
) {
  const r = `“${d.recipe}”`;
  const within = 'You’ll hear from us within 72 hours, usually sooner.';
  const lines: Record<ClaimEmailKind, [string, string]> = {
    received: [
      `We got your request · ${d.ref}`,
      `Thanks for getting in touch about ${r}.${d.asked ? ` You asked us to ${ASKED[d.asked.action](d.asked.creditTo)}.` : ''}\n\n` +
        `Your reference is ${d.ref}. ${within} If we need to confirm the account is yours, we’ll tell you how.`,
    ],
    in_review: [`We’re reviewing your request · ${d.ref}`, `We’re now looking at your request about ${r}. ${within}`],
    ask_proof: [
      `Please confirm it’s your account · ${d.ref}`,
      `Before we act on your request about ${r}, we need to confirm that the account it came from is yours.\n\n` +
        `Add this code to that account’s bio:\n\n    ${d.code}\n\n` +
        `Or send it to us in a direct message from that account. Then reply to this email. ` +
        `You can delete the code as soon as we’ve confirmed.`,
    ],
    offer_credit: [
      `Would credit work instead? · ${d.ref}`,
      `About ${r}: instead of taking it down, we can show it with your name and a link to your account, ` +
        `so people who cook it can find you.\n\n` +
        `Reply “credit” to go with that, or “remove” and we’ll take it down as you asked.`,
    ],
    reopened: [
      `We reopened your request · ${d.ref}`,
      `We’ve reopened your request about ${r} and are looking at it again. ${within}`,
    ],
    removed: [
      `Your recipe is removed · ${d.ref}`,
      `We’ve removed ${r} from Dinner Shelf. It’s no longer in Discover, and nobody can save it from your link again.\n\n` +
        `People who saved it earlier now see only a note that it was removed at your request, with a link to your original post.`,
    ],
    credited: [
      `Your credit is fixed · ${d.ref}`,
      `${r} now shows your name and links to your account on Dinner Shelf, ` +
        `including in the copies people have already saved.`,
    ],
    page_created: [
      `You’re verified on Dinner Shelf · ${d.ref}`,
      `Your recipes on Dinner Shelf now carry a verified mark and credit your account. ` +
        `New recipes from your account will be credited the same way.`,
    ],
    rejected: [
      `We couldn’t confirm your request · ${d.ref}`,
      `We couldn’t confirm that the account behind ${r} is yours, so we’ve closed this request ` +
        `and left the recipe as it is.\n\nIf it is yours, reply to this email and we’ll look again.`,
    ],
  };
  const [subject, body] = lines[kind];
  const note = d.note ? `\n\nA note from us:\n${d.note}` : '';
  return { subject, text: `Hi,\n\n${body}${note}\n\n— The Dinner Shelf team` };
}
