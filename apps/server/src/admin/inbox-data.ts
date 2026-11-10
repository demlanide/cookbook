import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import PostalMime, { type Address, type Email } from 'postal-mime';

import { nowIso, type Db } from '../db';
import { awsCreds, emailConfigured, sendEmail, signAws, type SendEmail } from '../email';

import { audit } from './audit';
import type { Admin } from './auth';

/**
 * The admin inbox. Mail to the addresses the legal pages name arrives at Amazon SES, which stores
 * each message in S3 under inbound/<mailbox>/ (one receipt rule per address, so the mailbox is
 * known even when we were only Bcc'd). The server picks them up every minute, keeps them here and
 * deletes them from S3. Replies go out through SES from the same address.
 */
export const MAILBOXES = [
  { key: 'support', label: 'Support', note: 'Help, billing and refunds' },
  { key: 'privacy', label: 'Privacy', note: 'Data requests and account deletion' },
  { key: 'creators', label: 'Creators', note: 'Credit, removal and claim replies' },
  { key: 'dmca', label: 'DMCA', note: 'Copyright notices' },
  { key: 'legal', label: 'Legal', note: 'Disputes and other rights' },
  { key: 'hello', label: 'Hello', note: 'Everything else' },
] as const;
export type Mailbox = (typeof MAILBOXES)[number]['key'];
export const isMailbox = (s: unknown): s is Mailbox => MAILBOXES.some((m) => m.key === s);

export const MAIL_DOMAIN = () => process.env.DS_MAIL_DOMAIN ?? 'dinnershelf.com';
export const mailboxAddress = (m: Mailbox) => `${m}@${MAIL_DOMAIN()}`;

export type ThreadStatus = 'open' | 'archived' | 'spam';
export const THREAD_STATUSES: ThreadStatus[] = ['open', 'archived', 'spam'];

/** A kept attachment; `cid` when the HTML shows it inline (src="cid:…"). */
export type Attachment = { name: string; type: string; size: number; file: string; cid?: string };

export type Thread = {
  id: string;
  mailbox: Mailbox;
  subject: string;
  counterpart: string;
  counterpartName: string | null;
  status: ThreadStatus;
  unread: boolean;
  snippet: string;
  createdAt: string;
  lastAt: string;
};

export type Message = {
  id: string;
  threadId: string;
  direction: 'in' | 'out';
  messageId: string | null;
  fromAddr: string;
  fromName: string | null;
  replyTo: string | null;
  to: string;
  cc: string | null;
  subject: string;
  text: string | null;
  html: string | null;
  attachments: Attachment[];
  spam: boolean;
  adminName: string | null;
  createdAt: string;
};

type ThreadRow = {
  id: string;
  mailbox: Mailbox;
  subject: string;
  counterpart: string;
  counterpart_name: string | null;
  status: ThreadStatus;
  unread: number;
  snippet: string;
  created_at: string;
  last_at: string;
};

const toThread = (r: ThreadRow): Thread => ({
  id: r.id,
  mailbox: r.mailbox,
  subject: r.subject,
  counterpart: r.counterpart,
  counterpartName: r.counterpart_name,
  status: r.status,
  unread: r.unread === 1,
  snippet: r.snippet,
  createdAt: r.created_at,
  lastAt: r.last_at,
});

// ---------- reading ----------

export function listThreads(
  db: Db,
  f: { status: ThreadStatus; mailbox?: Mailbox | null; q?: string | null },
): Thread[] {
  const where = ['status = ?'];
  const args: unknown[] = [f.status];
  if (f.mailbox) {
    where.push('mailbox = ?');
    args.push(f.mailbox);
  }
  if (f.q?.trim()) {
    const like = `%${f.q.trim().replace(/[%_\\]/g, (ch) => `\\${ch}`)}%`;
    where.push(
      `(subject LIKE ? ESCAPE '\\' OR counterpart LIKE ? ESCAPE '\\' OR counterpart_name LIKE ? ESCAPE '\\' OR snippet LIKE ? ESCAPE '\\')`,
    );
    args.push(like, like, like, like);
  }
  const rows = db
    .prepare(`SELECT * FROM mail_threads WHERE ${where.join(' AND ')} ORDER BY last_at DESC LIMIT 200`)
    .all(...args) as ThreadRow[];
  return rows.map(toThread);
}

/** Threads per status, and unread open threads per mailbox (for the tabs and the menu badge). */
export function inboxCounts(db: Db) {
  const byStatus = Object.fromEntries(THREAD_STATUSES.map((s) => [s, 0])) as Record<ThreadStatus, number>;
  for (const r of db.prepare('SELECT status, count(*) AS n FROM mail_threads GROUP BY status').all() as {
    status: ThreadStatus;
    n: number;
  }[])
    byStatus[r.status] = r.n;
  const unread = Object.fromEntries(MAILBOXES.map((m) => [m.key, 0])) as Record<Mailbox, number>;
  for (const r of db
    .prepare(`SELECT mailbox, count(*) AS n FROM mail_threads WHERE status = 'open' AND unread = 1 GROUP BY mailbox`)
    .all() as { mailbox: Mailbox; n: number }[])
    unread[r.mailbox] = r.n;
  return { byStatus, unread, unreadTotal: Object.values(unread).reduce((a, b) => a + b, 0) };
}

export function unreadThreads(db: Db): number {
  return (
    db.prepare(`SELECT count(*) AS n FROM mail_threads WHERE status = 'open' AND unread = 1`).get() as { n: number }
  ).n;
}

export function getThread(db: Db, id: string): Thread | null {
  const r = db.prepare('SELECT * FROM mail_threads WHERE id = ?').get(id) as ThreadRow | undefined;
  return r ? toThread(r) : null;
}

type MessageRow = {
  id: string;
  thread_id: string;
  direction: 'in' | 'out';
  message_id: string | null;
  from_addr: string;
  from_name: string | null;
  reply_to: string | null;
  to_addrs: string;
  cc_addrs: string | null;
  subject: string;
  text_body: string | null;
  html_body: string | null;
  attachments: string;
  spam: number;
  admin_name: string | null;
  created_at: string;
};

export function threadMessages(db: Db, threadId: string): Message[] {
  const rows = db
    .prepare(
      `SELECT m.*, a.name AS admin_name FROM mail_messages m LEFT JOIN admin_users a ON a.id = m.admin_id
       WHERE m.thread_id = ? ORDER BY m.created_at, m.rowid`,
    )
    .all(threadId) as MessageRow[];
  return rows.map(toMessage);
}

export function getMessage(db: Db, id: string): Message | null {
  const r = db
    .prepare(
      'SELECT m.*, a.name AS admin_name FROM mail_messages m LEFT JOIN admin_users a ON a.id = m.admin_id WHERE m.id = ?',
    )
    .get(id) as MessageRow | undefined;
  return r ? toMessage(r) : null;
}

const toMessage = (r: MessageRow): Message => ({
  id: r.id,
  threadId: r.thread_id,
  direction: r.direction,
  messageId: r.message_id,
  fromAddr: r.from_addr,
  fromName: r.from_name,
  replyTo: r.reply_to,
  to: r.to_addrs,
  cc: r.cc_addrs,
  subject: r.subject,
  text: r.text_body,
  html: r.html_body,
  attachments: JSON.parse(r.attachments) as Attachment[],
  spam: r.spam === 1,
  adminName: r.admin_name,
  createdAt: r.created_at,
});

/** A stored attachment's bytes, or null when the file is gone. */
export function readAttachment(dataDir: string, a: Attachment): Buffer | null {
  try {
    return readFileSync(path.join(dataDir, 'mail', a.file));
  } catch {
    return null;
  }
}

// ---------- changing ----------

export function markRead(db: Db, id: string, read = true) {
  db.prepare('UPDATE mail_threads SET unread = ? WHERE id = ?').run(read ? 0 : 1, id);
}

export function setThreadStatus(db: Db, admin: Admin, id: string, status: ThreadStatus): boolean {
  const t = getThread(db, id);
  if (!t) return false;
  if (t.status === status) return true;
  db.prepare('UPDATE mail_threads SET status = ? WHERE id = ?').run(status, id);
  audit(
    db,
    admin,
    `Mail thread ${status === 'open' ? 'reopened' : status === 'spam' ? 'marked spam' : 'archived'}`,
    { type: 'mail_thread', id },
    { status: t.status },
    { status },
  );
  return true;
}

/** Re: once, however many times it was already there. */
export const replySubject = (s: string) => (/^\s*re:/i.test(s) ? s.trim() : `Re: ${s.trim()}`);

/** “On Nov 9, 2026, Maya <maya@x.com> wrote:” and the text, each line quoted. */
function quoted(m: Message): string {
  const when = new Date(m.createdAt).toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  });
  const who = m.fromName ? `${m.fromName} <${m.fromAddr}>` : m.fromAddr;
  const body = (m.text ?? htmlToText(m.html ?? '')).trimEnd();
  return `On ${when} UTC, ${who} wrote:\n${body
    .split('\n')
    .map((l) => `> ${l}`)
    .join('\n')}`;
}

/**
 * Answers the thread's last incoming message from the thread's own address, threaded for the
 * person's mail app (In-Reply-To, References), and keeps the reply in the thread.
 */
export async function replyToThread(
  db: Db,
  admin: Admin,
  threadId: string,
  text: string,
  send: SendEmail = sendEmail,
): Promise<{ ok: true; message: Message } | { ok: false; error: string }> {
  const t = getThread(db, threadId);
  if (!t) return { ok: false, error: 'No such conversation' };
  const body = text.replace(/\r\n/g, '\n').trim();
  if (!body) return { ok: false, error: 'Write a reply first' };
  const msgs = threadMessages(db, threadId);
  const last = [...msgs].reverse().find((m) => m.direction === 'in');
  if (!last) return { ok: false, error: 'Nothing to reply to' };
  const to = last.replyTo ?? last.fromAddr;
  const subject = replySubject(last.subject || t.subject);
  const prevRefs = (db.prepare('SELECT refs FROM mail_messages WHERE id = ?').get(last.id) as { refs: string | null })
    .refs;
  const headers: Record<string, string> = {};
  if (last.messageId) {
    headers['In-Reply-To'] = last.messageId;
    // Keep References short: the first and the last few ids are what mail apps use.
    const refs = [...(prevRefs ?? '').split(/\s+/).filter(Boolean), last.messageId];
    headers.References = (refs.length > 10 ? [refs[0], ...refs.slice(-9)] : refs).join(' ');
  }
  const full = `${body}\n\n${quoted(last)}\n`;
  const from = `Dinner Shelf <${mailboxAddress(t.mailbox)}>`;
  let sesId: string | void;
  try {
    sesId = await send(to, subject, full, { from, headers });
  } catch (e) {
    console.error(`inbox reply ${threadId}:`, e);
    return { ok: false, error: 'The email didn’t go out. Try again in a minute.' };
  }
  const id = `msg_${randomUUID()}`;
  const at = nowIso();
  db.transaction(() => {
    db.prepare(
      `INSERT INTO mail_messages (id, thread_id, direction, ses_id, refs, from_addr, from_name, to_addrs, subject, text_body, admin_id, created_at)
       VALUES (?, ?, 'out', ?, ?, ?, 'Dinner Shelf', ?, ?, ?, ?, ?)`,
    ).run(
      id,
      threadId,
      sesId || null,
      headers.References ?? null,
      mailboxAddress(t.mailbox),
      to,
      subject,
      full,
      admin.id,
      at,
    );
    db.prepare(`UPDATE mail_threads SET last_at = ?, snippet = ?, unread = 0, status = 'open' WHERE id = ?`).run(
      at,
      snippetOf(`You: ${body}`),
      threadId,
    );
  })();
  audit(db, admin, 'Replied by email', { type: 'mail_thread', id: threadId }, undefined, { to, subject });
  return { ok: true, message: getMessage(db, id)! };
}

// ---------- receiving ----------

const first = (a: Address[] | Address | undefined): { name: string | null; address: string } | null => {
  for (const x of Array.isArray(a) ? a : a ? [a] : []) {
    const box = x.address ? x : x.group?.[0];
    if (box?.address) return { name: box.name?.trim() || null, address: box.address.toLowerCase() };
  }
  return null;
};
const list = (a: Address[] | undefined) =>
  (a ?? [])
    .flatMap((x) => (x.address ? [x] : (x.group ?? [])))
    .map((x) => x.address)
    .filter(Boolean)
    .join(', ');

/** Plain text from an HTML-only email, for the snippet and the quote in a reply. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const snippetOf = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 160);
const normSubject = (s: string) =>
  s
    .replace(/^\s*((re|fwd?|aw|sv)\s*:\s*)+/i, '')
    .trim()
    .toLowerCase();

/** The conversation this message continues: by its In-Reply-To/References, else same person + subject lately. */
function findThread(db: Db, mailbox: Mailbox, from: string, subject: string, refs: string[]): string | null {
  for (const ref of refs) {
    const byId = db.prepare('SELECT thread_id FROM mail_messages WHERE message_id = ? LIMIT 1').get(ref) as
      { thread_id: string } | undefined;
    if (byId) return byId.thread_id;
    // Our replies are known by SES's id, the local part of the Message-ID SES gave them.
    const local = ref.replace(/^</, '').split('@')[0];
    const bySes = local
      ? (db.prepare('SELECT thread_id FROM mail_messages WHERE ses_id = ? LIMIT 1').get(local) as
          { thread_id: string } | undefined)
      : undefined;
    if (bySes) return bySes.thread_id;
  }
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const recent = db
    .prepare(
      `SELECT id, subject FROM mail_threads WHERE mailbox = ? AND counterpart = ? AND last_at >= ? ORDER BY last_at DESC`,
    )
    .all(mailbox, from, since) as { id: string; subject: string }[];
  const want = normSubject(subject);
  return recent.find((t) => normSubject(t.subject) === want)?.id ?? null;
}

const safeName = (s: string) => s.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'file';

/**
 * Keeps one received email (raw MIME) for `mailbox`. `sourceKey` makes it idempotent: the same S3
 * object stored twice is one message. Returns the thread it joined, or null when it was a duplicate.
 */
export async function ingestEmail(
  db: Db,
  dataDir: string,
  mailbox: Mailbox,
  sourceKey: string,
  raw: Uint8Array,
  receivedAt = nowIso(),
): Promise<string | null> {
  if (db.prepare('SELECT 1 FROM mail_messages WHERE source_key = ?').get(sourceKey)) return null;
  const email: Email = await PostalMime.parse(raw);
  const header = (k: string) => email.headers.find((h) => h.key === k)?.value?.trim() ?? '';
  const spam = /^FAIL$/i.test(header('x-ses-spam-verdict')) || /^FAIL$/i.test(header('x-ses-virus-verdict'));
  const from = first(email.from) ?? first(email.sender) ?? { name: null, address: 'unknown' };
  const replyTo = first(email.replyTo);
  const counterpart = replyTo?.address ?? from.address;
  const subject = (email.subject ?? '').trim() || '(no subject)';
  const refs = [email.inReplyTo, ...(email.references ?? '').split(/\s+/)].filter(
    (r): r is string => !!r && r.length > 2,
  );
  const html = email.html?.trim() || null;
  const text = email.text?.trim() || (html ? htmlToText(html) : null);

  const id = `msg_${randomUUID()}`;
  const dir = path.join(dataDir, 'mail');
  mkdirSync(path.join(dir, id), { recursive: true });
  writeFileSync(path.join(dir, `${id}.eml`), raw);
  const attachments: Attachment[] = email.attachments.map((a, i) => {
    const bytes =
      typeof a.content === 'string'
        ? Buffer.from(a.content, a.encoding === 'base64' ? 'base64' : 'utf8')
        : Buffer.from(a.content as ArrayBuffer);
    const file = `${id}/${i}-${safeName(a.filename ?? `attachment-${i + 1}`)}`;
    writeFileSync(path.join(dir, file), bytes);
    const cid = a.contentId?.replace(/^<|>$/g, '');
    return {
      name: a.filename ?? `attachment-${i + 1}`,
      type: a.mimeType || 'application/octet-stream',
      size: bytes.length,
      file,
      ...(cid ? { cid } : {}),
    };
  });

  let threadId = '';
  db.transaction(() => {
    const existing = findThread(db, mailbox, counterpart, subject, refs);
    threadId = existing ?? `thr_${randomUUID()}`;
    if (existing) {
      // A new message brings an archived conversation back; spam stays spam.
      db.prepare(
        `UPDATE mail_threads SET last_at = max(last_at, ?), snippet = ?, unread = 1,
           status = CASE status WHEN 'archived' THEN 'open' ELSE status END WHERE id = ?`,
      ).run(receivedAt, snippetOf(text ?? ''), threadId);
    } else {
      db.prepare(
        `INSERT INTO mail_threads (id, mailbox, subject, counterpart, counterpart_name, status, unread, snippet, created_at, last_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      ).run(
        threadId,
        mailbox,
        subject,
        counterpart,
        (replyTo ?? from).name,
        spam ? 'spam' : 'open',
        snippetOf(text ?? ''),
        receivedAt,
        receivedAt,
      );
    }
    db.prepare(
      `INSERT INTO mail_messages (id, thread_id, direction, source_key, message_id, refs, from_addr, from_name, reply_to, to_addrs, cc_addrs,
         subject, text_body, html_body, attachments, spam, created_at)
       VALUES (?, ?, 'in', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      threadId,
      sourceKey,
      email.messageId ?? null,
      email.references ?? null,
      from.address,
      from.name,
      replyTo && replyTo.address !== from.address ? replyTo.address : null,
      list(email.to) || mailboxAddress(mailbox),
      list(email.cc) || null,
      subject,
      text,
      html,
      JSON.stringify(attachments),
      spam ? 1 : 0,
      receivedAt,
    );
  })();
  return threadId;
}

/** Where received mail waits: S3 (SES writes there) in production, a fake in tests. */
export type MailSource = {
  list(): Promise<{ key: string; at: string }[]>;
  get(key: string): Promise<Uint8Array>;
  remove(key: string): Promise<void>;
};

/** The S3 bucket SES's receipt rules write to, through the same signed requests as sending. */
export function s3Source(bucket: string): MailSource {
  const call = async (method: 'GET' | 'DELETE', key: string, query: Record<string, string> = {}) => {
    const { region, accessKeyId, secretAccessKey } = awsCreds();
    const url = new URL(
      `https://${bucket}.s3.${region}.amazonaws.com/${key.split('/').map(encodeURIComponent).join('/')}`,
    );
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    const headers = signAws({
      method,
      url,
      body: '',
      headers: { 'x-amz-content-sha256': 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
      region,
      service: 's3',
      accessKeyId,
      secretAccessKey,
    });
    const res = await fetch(url, { method, headers, signal: AbortSignal.timeout(30_000) });
    if (!res.ok && !(method === 'DELETE' && res.status === 404))
      throw new Error(`S3 ${method} ${key || '(list)'}: ${res.status} ${await res.text()}`);
    return res;
  };
  return {
    async list() {
      const xml = await (await call('GET', '', { 'list-type': '2', prefix: 'inbound/', 'max-keys': '200' })).text();
      return [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map((m) => ({
        key: decodeXml(/<Key>([\s\S]*?)<\/Key>/.exec(m[1])?.[1] ?? ''),
        at: /<LastModified>([\s\S]*?)<\/LastModified>/.exec(m[1])?.[1] ?? nowIso(),
      }));
    },
    async get(key) {
      return new Uint8Array(await (await call('GET', key)).arrayBuffer());
    },
    async remove(key) {
      await call('DELETE', key);
    },
  };
}

const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

let polling: Promise<number> | null = null;

/**
 * Takes everything waiting in the source: keeps it, then deletes it there. One run at a time;
 * a second call while one runs waits for it. Returns how many emails were new.
 */
export function pollInbox(db: Db, dataDir: string, source: MailSource): Promise<number> {
  polling ??= (async () => {
    let added = 0;
    try {
      for (const { key, at } of (await source.list()).sort((a, b) => a.at.localeCompare(b.at))) {
        const [, box, name] = key.split('/');
        // SES's own "rule set up" check, and anything outside a known mailbox, isn't mail for us.
        if (!isMailbox(box) || !name || name === 'AMAZON_SES_SETUP_NOTIFICATION') {
          await source.remove(key);
          continue;
        }
        try {
          if (await ingestEmail(db, dataDir, box, key, await source.get(key), new Date(at).toISOString())) added++;
          await source.remove(key);
        } catch (e) {
          // Left in S3 to try again next minute (S3 drops it after 30 days).
          console.error(`inbox: couldn't take ${key}:`, e);
        }
      }
    } finally {
      polling = null;
    }
    return added;
  })();
  return polling;
}

/** The inbox's S3 bucket, when receiving is set up (DS_INBOUND_BUCKET and the AWS keys). */
export function inboxSource(): MailSource | null {
  const bucket = process.env.DS_INBOUND_BUCKET;
  return bucket && emailConfigured() ? s3Source(bucket) : null;
}

let started = false;

/** Checks for new mail every minute. Not in tests, and only when receiving is set up. */
export function startInboxPolling(db: Db, dataDir: string) {
  const source = inboxSource();
  if (started || !source || process.env.VITEST || process.env.NODE_ENV === 'test') return;
  started = true;
  const run = () => void pollInbox(db, dataDir, source).catch((e) => console.error('inbox poll failed:', e));
  run();
  setInterval(run, 60_000).unref();
}
