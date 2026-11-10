import { Hono } from 'hono';

import type { Db } from '../../db';
import { can, requireScreen, type AdminEnv } from '../auth';
import { getClaim } from '../claims-data';
import {
  MAILBOXES,
  THREAD_STATUSES,
  getMessage,
  getThread,
  inboxCounts,
  inboxSource,
  isMailbox,
  listThreads,
  mailboxAddress,
  markRead,
  pollInbox,
  readAttachment,
  replyToThread,
  setThreadStatus,
  threadMessages,
  type Mailbox,
  type Message,
  type Thread,
  type ThreadStatus,
} from '../inbox-data';
import { back, flash, render, type AdminDeps } from '../page';
import { Card, PageHeader, Pill, Segments, dateTime, day } from '../ui';

const STATUS_LABEL: Record<ThreadStatus, string> = { open: 'Inbox', archived: 'Archived', spam: 'Spam' };
const statusParam = (s: string | undefined): ThreadStatus =>
  THREAD_STATUSES.includes(s as ThreadStatus) ? (s as ThreadStatus) : 'open';
const boxLabel = (m: Mailbox) => MAILBOXES.find((b) => b.key === m)!.label;

/** The list's address with one thing changed: `/admin/inbox?status=open&box=support&id=…`. */
function href(cur: { status: ThreadStatus; box: Mailbox | null; q: string }, change: Record<string, string | null>) {
  const u = new URLSearchParams();
  const all = { status: cur.status, box: cur.box, q: cur.q || null, ...change };
  for (const [k, v] of Object.entries(all)) if (v && !(k === 'status' && v === 'open')) u.set(k, v);
  const s = u.toString();
  return `/admin/inbox${s ? `?${s}` : ''}`;
}

/**
 * The team inbox: mail to support@, privacy@, creators@, dmca@, legal@ and hello@, read and answered
 * here. Owner and Support only — these messages carry people's personal data.
 */
export function inboxRoutes({ db, dataDir }: AdminDeps) {
  const r = new Hono<AdminEnv>();
  for (const p of ['/admin/inbox', '/admin/v1/inbox']) {
    r.use(p, requireScreen('inbox'));
    r.use(`${p}/*`, requireScreen('inbox'));
  }
  const editing = requireScreen('inbox', 'edit');

  r.get('/admin/inbox', (c) => {
    const status = statusParam(c.req.query('status'));
    const box = isMailbox(c.req.query('box')) ? (c.req.query('box') as Mailbox) : null;
    const q = (c.req.query('q') ?? '').slice(0, 100);
    const cur = { status, box, q };
    const threads = listThreads(db, { status, mailbox: box, q });
    const asked = c.req.query('id') ? getThread(db, c.req.query('id')!) : null;
    // Opening a conversation reads it; the one shown by default stays as it was.
    if (asked?.unread) markRead(db, asked.id);
    const sel = asked ? { ...asked, unread: false } : (threads[0] ?? null);
    const counts = inboxCounts(db);
    const mayEdit = can(c.get('admin'), 'inbox', 'edit');
    const receiving = !!inboxSource();
    return render(
      c,
      db,
      'inbox',
      'Inbox',
      <>
        <PageHeader
          title="Team"
          italic="inbox"
          sub={`Mail to ${MAILBOXES.map((m) => `${m.key}@`).join(', ')}${mailboxAddress('hello').split('@')[1]}`}
          actions={
            receiving ? (
              <form method="post" action="/admin/inbox/check" style="display: inline">
                <button type="submit" class="btn secondary">
                  Check for new mail
                </button>
              </form>
            ) : null
          }
        />
        {flash(c)}
        {receiving ? null : (
          <div class="flash bad">
            Receiving isn’t set up on this server: set DS_INBOUND_BUCKET and the AWS keys (deploy/README, “Email”). Mail
            waits in S3 until then.
          </div>
        )}
        <div style="display: flex; flex-wrap: wrap; gap: 10px; align-items: center">
          <Segments
            label="Mailbox"
            items={[
              {
                label: `All${counts.unreadTotal ? ` ${counts.unreadTotal}` : ''}`,
                href: href(cur, { box: null, id: null }),
                on: !box,
              },
              ...MAILBOXES.map((m) => ({
                label: `${m.label}${counts.unread[m.key] ? ` ${counts.unread[m.key]}` : ''}`,
                href: href(cur, { box: m.key, id: null }),
                on: box === m.key,
              })),
            ]}
          />
          <form method="get" action="/admin/inbox" style="display: flex; gap: 8px; margin-left: auto">
            {status !== 'open' ? <input type="hidden" name="status" value={status} /> : null}
            {box ? <input type="hidden" name="box" value={box} /> : null}
            <input
              class="input"
              type="search"
              name="q"
              value={q}
              placeholder="Search sender or subject"
              aria-label="Search mail"
            />
          </form>
        </div>
        <div class="row" style="align-items: flex-start">
          <Card
            title={box ? `${boxLabel(box)} · ${mailboxAddress(box)}` : 'All mailboxes'}
            aside={
              <Segments
                label="Folder"
                items={THREAD_STATUSES.map((s) => ({
                  label: `${STATUS_LABEL[s]} ${counts.byStatus[s]}`,
                  href: href(cur, { status: s, id: null }),
                  on: s === status,
                }))}
              />
            }
            style="flex: 1 1 460px; min-width: 0"
          >
            {threads.length === 0 ? (
              <div class="empty">
                {q ? 'Nothing matches.' : status === 'open' ? 'No mail here yet.' : 'Nothing here.'}
              </div>
            ) : (
              <div role="list" style="display: flex; flex-direction: column">
                {threads.map((t) => (
                  <ThreadRow t={t} on={t.id === sel?.id} link={href(cur, { id: t.id })} showBox={!box} />
                ))}
              </div>
            )}
          </Card>
          {sel ? (
            <Detail
              db={db}
              thread={sel}
              messages={threadMessages(db, sel.id)}
              mayEdit={mayEdit}
              images={c.req.query('images') === '1'}
              self={href(cur, { id: sel.id })}
            />
          ) : null}
        </div>
      </>,
    );
  });

  r.post('/admin/inbox/check', editing, async (c) => {
    const source = inboxSource();
    if (!source) return back(c, '/admin/inbox', { err: 'Receiving isn’t set up on this server' });
    try {
      const n = await pollInbox(db, dataDir, source);
      return back(c, '/admin/inbox', { ok: n ? `${n} new ${n === 1 ? 'email' : 'emails'}` : 'No new mail' });
    } catch (e) {
      console.error('inbox check failed:', e);
      return back(c, '/admin/inbox', { err: 'Couldn’t reach the mail store. Try again in a minute.' });
    }
  });

  r.post('/admin/inbox/:id/reply', editing, async (c) => {
    const id = c.req.param('id');
    const f = await c.req.parseBody();
    const to = `/admin/inbox?id=${encodeURIComponent(id)}`;
    const res = await replyToThread(db, c.get('admin'), id, String(f.text ?? '').slice(0, 20_000));
    if (!res.ok) return back(c, to, { err: res.error });
    return back(c, to, { ok: `Sent to ${res.message.to}` });
  });

  r.post('/admin/inbox/:id/status', editing, async (c) => {
    const id = c.req.param('id');
    const f = await c.req.parseBody();
    const status = String(f.status ?? '');
    if (!THREAD_STATUSES.includes(status as ThreadStatus)) return back(c, '/admin/inbox', { err: 'Unknown folder' });
    if (!setThreadStatus(db, c.get('admin'), id, status as ThreadStatus))
      return back(c, '/admin/inbox', { err: 'No such conversation' });
    return back(c, `/admin/inbox?status=${status}&id=${encodeURIComponent(id)}`, {
      ok: status === 'open' ? 'Moved to Inbox' : status === 'spam' ? 'Marked as spam' : 'Archived',
    });
  });

  r.post('/admin/inbox/:id/unread', editing, (c) => {
    const t = getThread(db, c.req.param('id'));
    if (t) markRead(db, t.id, false);
    return back(c, `/admin/inbox${t && t.status !== 'open' ? `?status=${t.status}` : ''}`, { ok: 'Marked unread' });
  });

  /**
   * An email's HTML, for the sandboxed frame on the thread: no scripts, no forms, no requests out
   * (remote images only when asked), links open in a new tab. Inline images come along as data URIs.
   */
  r.get('/admin/inbox/message/:id/body', (c) => {
    const m = getMessage(db, c.req.param('id'));
    if (!m?.html) return c.text('Not found', 404);
    let html = m.html;
    for (const a of m.attachments) {
      if (!a.cid || !/^image\/(png|jpe?g|gif|webp)$/i.test(a.type)) continue;
      const bytes = readAttachment(dataDir, a);
      if (bytes) html = html.split(`cid:${a.cid}`).join(`data:${a.type};base64,${bytes.toString('base64')}`);
    }
    const images = c.req.query('images') === '1' ? ' https: http:' : '';
    return c.body(
      `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>body{margin:0;padding:2px;font:14px/1.5 -apple-system,system-ui,sans-serif;color:#111;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}</style></head><body>${html}</body></html>`,
      200,
      {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; img-src data:${images}; font-src data:; sandbox allow-popups allow-popups-to-escape-sandbox`,
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'cache-control': 'private, no-store',
      },
    );
  });

  /** Attachments always download (never open on the admin's own address). */
  r.get('/admin/inbox/message/:id/attachment/:n', (c) => {
    const m = getMessage(db, c.req.param('id'));
    const a = m?.attachments[Number(c.req.param('n'))];
    const bytes = a ? readAttachment(dataDir, a) : null;
    if (!a || !bytes) return c.text('Not found', 404);
    return c.body(new Uint8Array(bytes), 200, {
      'content-type': 'application/octet-stream',
      'content-disposition': `attachment; filename="${a.name.replace(/[^\w.\- ]+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(a.name)}`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    });
  });

  // ---------- JSON (/admin/v1) ----------

  r.get('/admin/v1/inbox', (c) => {
    const box = c.req.query('box');
    return c.json({
      ok: true,
      counts: inboxCounts(db),
      threads: listThreads(db, {
        status: statusParam(c.req.query('status')),
        mailbox: isMailbox(box) ? box : null,
        q: c.req.query('q'),
      }),
    });
  });

  r.get('/admin/v1/inbox/:id', (c) => {
    const t = getThread(db, c.req.param('id'));
    if (!t) return c.json({ ok: false, error: 'not_found' }, 404);
    return c.json({ ok: true, thread: t, messages: threadMessages(db, t.id) });
  });

  return r;
}

function ago(iso: string) {
  const m = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m`;
  if (m < 48 * 60) return `${Math.floor(m / 60)}h`;
  return day(iso);
}

const size = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

function ThreadRow({ t, on, link, showBox }: { t: Thread; on: boolean; link: string; showBox: boolean }) {
  return (
    <a
      role="listitem"
      href={link}
      aria-current={on ? 'true' : undefined}
      style={`display: flex; gap: 10px; padding: 12px 10px; border-bottom: 1px solid #EDEDEA; text-decoration: none; border-radius: 10px; ${on ? 'background: #FAFAF8;' : ''}`}
    >
      <span
        aria-label={t.unread ? 'Unread' : undefined}
        style={`flex: 0 0 8px; height: 8px; margin-top: 7px; border-radius: 4px; background: ${t.unread ? '#9C4126' : 'transparent'}`}
      ></span>
      <span style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px">
        <span style="display: flex; gap: 8px; align-items: baseline">
          <span
            style={`flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; ${t.unread ? 'font-weight: 600' : ''}`}
          >
            {t.counterpartName ?? t.counterpart}
          </span>
          {showBox ? <span style="font-size: 12px; color: #666660">{t.mailbox}@</span> : null}
          <span style="font-size: 12px; color: #666660; white-space: nowrap">{ago(t.lastAt)}</span>
        </span>
        <span
          style={`font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; ${t.unread ? 'font-weight: 600' : ''}`}
        >
          {t.subject}
        </span>
        <span style="font-size: 13px; color: #666660; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">
          {t.snippet}
        </span>
      </span>
    </a>
  );
}

/** A creator-claim reference in the subject (“… · CLM-1A2B3C”) links to that claim. */
function claimLink(db: Db, subject: string): { href: string; ref: string } | null {
  const ref = /CLM-([0-9A-F]{6})/i.exec(subject);
  if (!ref) return null;
  const row = db
    .prepare(`SELECT id FROM creator_requests WHERE lower(substr(replace(id, '-', ''), 1, 6)) = ? LIMIT 1`)
    .get(ref[1].toLowerCase()) as { id: string } | undefined;
  const claim = row ? getClaim(db, row.id) : null;
  return claim ? { href: `/admin/claims?status=${claim.status}&id=${claim.id}`, ref: claim.ref } : null;
}

function Detail({
  db,
  thread: t,
  messages,
  mayEdit,
  images,
  self,
}: {
  db: Db;
  thread: Thread;
  messages: Message[];
  mayEdit: boolean;
  images: boolean;
  self: string;
}) {
  const last = [...messages].reverse().find((m) => m.direction === 'in');
  const claim = claimLink(db, t.subject);
  const hasRemote = messages.some((m) => m.html && /<img[^>]+src=["']?https?:/i.test(m.html));
  return (
    <section aria-label={`Conversation: ${t.subject}`} class="card" style="flex: 1 1 520px; gap: 16px; min-width: 0">
      <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px">
        <span style="font-size: 13px; color: #666660">
          {mailboxAddress(t.mailbox)} · {MAILBOXES.find((b) => b.key === t.mailbox)!.note}
        </span>
        <Pill status={t.status} label={STATUS_LABEL[t.status]} />
      </div>
      <h2 style="margin: 0; font-size: 20px; font-weight: 600; overflow-wrap: anywhere">{t.subject}</h2>
      {claim ? (
        <div class="flash" style="background: #FAFAF8; color: #111111">
          About creator claim <a href={claim.href}>{claim.ref}</a>
        </div>
      ) : null}
      {t.status === 'spam' ? (
        <div class="flash bad">
          Amazon SES flagged this as spam or a virus. Don’t open attachments you didn’t expect.
        </div>
      ) : null}

      {mayEdit ? (
        <div style="display: flex; flex-wrap: wrap; gap: 8px">
          {t.status !== 'archived' ? <StatusButton id={t.id} status="archived" label="Archive" /> : null}
          {t.status !== 'open' ? <StatusButton id={t.id} status="open" label="Move to Inbox" /> : null}
          {t.status !== 'spam' ? <StatusButton id={t.id} status="spam" label="Spam" /> : null}
          <form method="post" action={`/admin/inbox/${t.id}/unread`} style="display: inline">
            <button type="submit" class="btn secondary">
              Mark unread
            </button>
          </form>
          {hasRemote && !images ? (
            <a class="btn secondary" href={`${self}&images=1`}>
              Load remote images
            </a>
          ) : null}
        </div>
      ) : null}

      {messages.map((m) => (
        <MessageView m={m} images={images} />
      ))}

      {mayEdit && last && t.status !== 'spam' ? (
        <form
          method="post"
          action={`/admin/inbox/${t.id}/reply`}
          style="display: flex; flex-direction: column; gap: 10px"
        >
          <label for="reply" class="eyebrow">
            Reply to {last.replyTo ?? last.fromAddr}
          </label>
          <textarea
            id="reply"
            name="text"
            class="input"
            rows={6}
            required
            placeholder="Write your reply. The message you’re answering is quoted below it."
          ></textarea>
          <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px">
            <button type="submit" class="btn primary">
              Send from {mailboxAddress(t.mailbox)}
            </button>
            <span style="font-size: 13px; color: #666660">Sent as “Dinner Shelf”, logged in the audit log.</span>
          </div>
        </form>
      ) : null}
    </section>
  );
}

function StatusButton({ id, status, label }: { id: string; status: ThreadStatus; label: string }) {
  return (
    <form method="post" action={`/admin/inbox/${id}/status`} style="display: inline">
      <input type="hidden" name="status" value={status} />
      <button type="submit" class="btn secondary">
        {label}
      </button>
    </form>
  );
}

function MessageView({ m, images }: { m: Message; images: boolean }) {
  const out = m.direction === 'out';
  const files = m.attachments.map((a, i) => ({ a, i })).filter(({ a }) => !(a.cid && m.html?.includes(`cid:${a.cid}`)));
  return (
    <article
      style={`display: flex; flex-direction: column; gap: 10px; padding: 14px 16px; border-radius: 16px; border: 1px solid #EDEDEA; ${out ? 'background: #FAFAF8;' : ''}`}
    >
      <header style="display: flex; flex-wrap: wrap; gap: 4px 12px; justify-content: space-between; font-size: 13px">
        <span style="display: flex; flex-direction: column; min-width: 0">
          <span style="font-weight: 600; font-size: 14px; overflow-wrap: anywhere">
            {out ? `${m.adminName ?? 'Admin'} (Dinner Shelf)` : (m.fromName ?? m.fromAddr)}
            {!out && m.fromName ? <span style="font-weight: 400; color: #666660"> &lt;{m.fromAddr}&gt;</span> : null}
          </span>
          <span style="color: #666660; overflow-wrap: anywhere">
            {out ? `From ${m.fromAddr} to ${m.to}` : `To ${m.to}`}
            {m.cc ? ` · Cc ${m.cc}` : ''}
            {m.replyTo ? ` · Reply-To ${m.replyTo}` : ''}
          </span>
        </span>
        <span style="color: #666660; white-space: nowrap">{dateTime(m.createdAt)} UTC</span>
      </header>
      {m.html && !out ? (
        <iframe
          title={`Email from ${m.fromAddr}`}
          src={`/admin/inbox/message/${m.id}/body${images ? '?images=1' : ''}`}
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          referrerpolicy="no-referrer"
          loading="lazy"
          style="width: 100%; height: 420px; border: 0; resize: vertical; overflow: auto"
        ></iframe>
      ) : (
        <div style="font-size: 14px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere">
          {m.text ?? ''}
        </div>
      )}
      {files.length ? (
        <div style="display: flex; flex-wrap: wrap; gap: 8px">
          {files.map(({ a, i }) => (
            <a class="btn secondary" href={`/admin/inbox/message/${m.id}/attachment/${i}`} download>
              {a.name} · {size(a.size)}
            </a>
          ))}
        </div>
      ) : null}
    </article>
  );
}
