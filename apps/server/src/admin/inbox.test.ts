import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { createApp } from '../app';
import { openDb } from '../db';
import type { SendEmail } from '../email';

import { createAdmin, type Admin } from './auth';
import {
  getThread,
  ingestEmail,
  listThreads,
  pollInbox,
  replyToThread,
  setThreadStatus,
  threadMessages,
  unreadThreads,
  type MailSource,
} from './inbox-data';

const enc = (s: string) => new TextEncoder().encode(s.replace(/\n/g, '\r\n'));

const plain = (
  o: { from?: string; subject?: string; body?: string; id?: string; inReplyTo?: string; spam?: boolean } = {},
) =>
  enc(`From: ${o.from ?? 'Maya Chen <maya@example.com>'}
To: support@dinnershelf.com
Subject: ${o.subject ?? 'Refund please'}
Message-ID: ${o.id ?? '<m1@example.com>'}
${o.inReplyTo ? `In-Reply-To: ${o.inReplyTo}\nReferences: ${o.inReplyTo}\n` : ''}X-SES-Spam-Verdict: ${o.spam ? 'FAIL' : 'PASS'}
X-SES-Virus-Verdict: PASS
Date: Mon, 09 Nov 2026 10:00:00 +0000
Content-Type: text/plain; charset=utf-8

${o.body ?? 'Hi, I was charged twice this month.\nCan you refund one?'}
`);

const withHtml = enc(`From: dmca-agent@law.example
To: dmca@dinnershelf.com
Subject: Takedown notice
Message-ID: <h1@law.example>
Content-Type: multipart/mixed; boundary="mix"

--mix
Content-Type: multipart/related; boundary="rel"

--rel
Content-Type: text/html; charset=utf-8

<p>See <img src="cid:logo@law"> and <img src="https://track.example/p.gif"></p><script>alert(1)</script>
--rel
Content-Type: image/png
Content-ID: <logo@law>
Content-Transfer-Encoding: base64

iVBORw0KGgo=
--rel--
--mix
Content-Type: application/pdf; name="notice.pdf"
Content-Disposition: attachment; filename="notice.pdf"
Content-Transfer-Encoding: base64

JVBERi0xLjQK
--mix--
`);

function setup() {
  const db = openDb(':memory:');
  const dataDir = mkdtempSync(path.join(tmpdir(), 'ds-inbox-'));
  createAdmin(db, { name: 'Alex', role: 'owner', password: 'correct horse battery' });
  createAdmin(db, { name: 'Kim', role: 'support', password: 'helping people out' });
  createAdmin(db, { name: 'Eve', role: 'editor', password: 'editing all day' });
  createAdmin(db, { name: 'Sam', role: 'analyst', password: 'numbers only please' });
  const app = createApp({ db, dataDir, fetchCover: async () => null });
  const as = async (password: string) => {
    const res = await app.request('/admin/login', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ password }).toString(),
    });
    const cookie = res.headers.get('set-cookie')?.split(';')[0] ?? '';
    return {
      get: (p: string) => app.request(p, { headers: { cookie } }),
      post: (p: string, form: Record<string, string> = {}) =>
        app.request(p, {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams(form).toString(),
        }),
    };
  };
  const admin = db.prepare(`SELECT id, email, name, role FROM admin_users WHERE role = 'support'`).get() as Admin;
  return { db, dataDir, app, as, admin };
}

describe('admin inbox', () => {
  it('keeps a received email as an unread conversation in its mailbox', async () => {
    const { db, dataDir } = setup();
    const id = await ingestEmail(db, dataDir, 'support', 'inbound/support/a1', plain());
    const t = getThread(db, id!)!;
    expect(t).toMatchObject({
      mailbox: 'support',
      subject: 'Refund please',
      counterpart: 'maya@example.com',
      counterpartName: 'Maya Chen',
      status: 'open',
      unread: true,
      snippet: 'Hi, I was charged twice this month. Can you refund one?',
    });
    expect(unreadThreads(db)).toBe(1);
    // The same stored object again is not a second message.
    expect(await ingestEmail(db, dataDir, 'support', 'inbound/support/a1', plain())).toBeNull();
    expect(threadMessages(db, t.id)).toHaveLength(1);
  });

  it('answers from the mailbox’s own address, threaded, and their answer joins the conversation', async () => {
    const { db, dataDir, admin } = setup();
    const tid = (await ingestEmail(db, dataDir, 'support', 'inbound/support/a1', plain()))!;
    setThreadStatus(db, admin, tid, 'archived');
    const sent: Parameters<SendEmail>[] = [];
    const send: SendEmail = async (...args) => {
      sent.push(args);
      return '0100018cabc-ses';
    };
    const res = await replyToThread(db, admin, tid, 'Done, refunded.', send);
    expect(res.ok).toBe(true);
    const [to, subject, text, opts] = sent[0];
    expect(to).toBe('maya@example.com');
    expect(subject).toBe('Re: Refund please');
    expect(text).toMatch(
      /^Done, refunded\.\n\nOn .+ UTC, Maya Chen <maya@example.com> wrote:\n> Hi, I was charged twice/,
    );
    expect(opts).toMatchObject({
      from: 'Dinner Shelf <support@dinnershelf.com>',
      headers: { 'In-Reply-To': '<m1@example.com>', References: '<m1@example.com>' },
    });
    expect(getThread(db, tid)).toMatchObject({ status: 'open', unread: false, snippet: 'You: Done, refunded.' });

    // Their mail app answers our reply, whose Message-ID SES made from its id.
    setThreadStatus(db, admin, tid, 'archived');
    const again = await ingestEmail(
      db,
      dataDir,
      'support',
      'inbound/support/a2',
      plain({
        subject: 'Re: Re: Refund please',
        id: '<m2@example.com>',
        inReplyTo: '<0100018cabc-ses@us-east-2.amazonses.com>',
        body: 'Thanks!',
      }),
    );
    expect(again).toBe(tid);
    expect(getThread(db, tid)).toMatchObject({ status: 'open', unread: true, snippet: 'Thanks!' });
    expect(threadMessages(db, tid).map((m) => m.direction)).toEqual(['in', 'out', 'in']);
  });

  it('puts mail SES flags as spam in Spam, and a new subject from the same person in its own thread', async () => {
    const { db, dataDir } = setup();
    const spam = await ingestEmail(
      db,
      dataDir,
      'hello',
      'inbound/hello/s1',
      plain({ spam: true, from: 'win@prize.example', subject: 'You won' }),
    );
    expect(getThread(db, spam!)!.status).toBe('spam');
    expect(unreadThreads(db)).toBe(0);
    const a = await ingestEmail(db, dataDir, 'support', 'inbound/support/b1', plain({ id: '<b1@x>' }));
    const b = await ingestEmail(
      db,
      dataDir,
      'support',
      'inbound/support/b2',
      plain({ id: '<b2@x>', subject: 'Another question' }),
    );
    const c = await ingestEmail(
      db,
      dataDir,
      'support',
      'inbound/support/b3',
      plain({ id: '<b3@x>', subject: 'RE: Refund please' }),
    );
    expect(a).not.toBe(b);
    expect(c).toBe(a);
    expect(listThreads(db, { status: 'open', q: 'another' }).map((t) => t.id)).toEqual([b]);
  });

  it('takes everything waiting in S3, skips SES’s setup check, and leaves what failed for next time', async () => {
    const { db, dataDir } = setup();
    const store = new Map<string, Uint8Array>([
      ['inbound/support/AMAZON_SES_SETUP_NOTIFICATION', enc('setup')],
      ['inbound/privacy/p1', plain({ subject: 'Delete my data', id: '<p1@x>' })],
      ['inbound/creators/c1', plain({ subject: 'Credit fix', id: '<c1@x>' })],
      ['inbound/creators/broken', enc('')],
    ]);
    const source: MailSource = {
      list: async () => [...store.keys()].map((key) => ({ key, at: '2026-11-09T10:00:00Z' })),
      get: async (k) => {
        if (k.endsWith('broken')) throw new Error('network');
        return store.get(k)!;
      },
      remove: async (k) => void store.delete(k),
    };
    expect(await pollInbox(db, dataDir, source)).toBe(2);
    expect([...store.keys()]).toEqual(['inbound/creators/broken']);
    expect(listThreads(db, { status: 'open', mailbox: 'privacy' })[0]).toMatchObject({
      subject: 'Delete my data',
      lastAt: '2026-11-09T10:00:00.000Z',
    });
  });

  it('shows HTML mail in a locked-down frame and downloads attachments', async () => {
    const { db, dataDir, as } = setup();
    const tid = (await ingestEmail(db, dataDir, 'dmca', 'inbound/dmca/h1', withHtml))!;
    const [m] = threadMessages(db, tid);
    expect(m.attachments.map((a) => [a.name, a.cid ?? null])).toEqual([
      ['attachment-1', 'logo@law'],
      ['notice.pdf', null],
    ]);
    const owner = await as('correct horse battery');
    const page = await (await owner.get(`/admin/inbox?box=dmca&id=${tid}`)).text();
    expect(page).toContain(`/admin/inbox/message/${m.id}/body`);
    expect(page).toContain('sandbox="allow-popups allow-popups-to-escape-sandbox"');
    expect(page).toContain('Load remote images');
    expect(page).toContain('notice.pdf');
    expect(page).not.toContain('>attachment-1'); // shown inline, not as a file

    const body = await owner.get(`/admin/inbox/message/${m.id}/body`);
    const csp = body.headers.get('content-security-policy')!;
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain('img-src data:;');
    expect(csp).toContain('sandbox');
    const html = await body.text();
    expect(html).toContain('src="data:image/png;base64,iVBORw0KGgo="');
    expect(
      (await owner.get(`/admin/inbox/message/${m.id}/body?images=1`)).headers.get('content-security-policy'),
    ).toContain('img-src data: https:');

    const file = await owner.get(`/admin/inbox/message/${m.id}/attachment/1`);
    expect(file.headers.get('content-type')).toBe('application/octet-stream');
    expect(file.headers.get('content-disposition')).toContain('attachment; filename="notice.pdf"');
    expect(new TextDecoder().decode(await file.arrayBuffer())).toBe('%PDF-1.4\n');
  });

  it('is for Owner and Support only; opening a conversation reads it', async () => {
    const { db, dataDir, as } = setup();
    const tid = (await ingestEmail(
      db,
      dataDir,
      'privacy',
      'inbound/privacy/r1',
      plain({ subject: 'Delete my account' }),
    ))!;
    expect((await (await as('editing all day')).get('/admin/inbox')).status).toBe(403);
    expect((await (await as('numbers only please')).get('/admin/inbox')).status).toBe(403);

    const kim = await as('helping people out');
    const list = await (await kim.get('/admin/inbox')).text();
    expect(list).toContain('Delete my account');
    expect(list).toMatch(/class="navBadge">1</);
    expect(getThread(db, tid)!.unread).toBe(true); // shown by default, not opened
    await kim.get(`/admin/inbox?id=${tid}`);
    expect(getThread(db, tid)!.unread).toBe(false);

    // Reply through the form (no AWS keys in tests: SES isn't called, the reply is still kept).
    const sent = await kim.post(`/admin/inbox/${tid}/reply`, { text: 'Your account is deleted.' });
    expect(new URL(sent.headers.get('location')!, 'http://x').searchParams.get('ok')).toBe('Sent to maya@example.com');
    expect(threadMessages(db, tid).at(-1)).toMatchObject({
      direction: 'out',
      fromAddr: 'privacy@dinnershelf.com',
      adminName: 'Kim',
    });

    await kim.post(`/admin/inbox/${tid}/status`, { status: 'archived' });
    expect(getThread(db, tid)!.status).toBe('archived');
    const audit = db.prepare(`SELECT action FROM audit_log WHERE object_type = 'mail_thread' ORDER BY id`).all();
    expect(audit).toEqual([{ action: 'Replied by email' }, { action: 'Mail thread archived' }]);
  });
});
