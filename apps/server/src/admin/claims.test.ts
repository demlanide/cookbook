import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ImportResponse } from '@dinnershelf/shared';

import { createApp } from '../app';
import { openDb, type Db } from '../db';
import { createCreatorRequest, publishImport, recordImport } from '../discover';
import type { SendEmail } from '../email';
import { doNotImport } from './import-jobs';

import { adminSetup } from './admin.test';
import { createAdmin } from './auth';
import { claimKpis, claimsCsv, getClaim, setClaimMailer } from './claims-data';
import { addItem, createCollection, updateCollection } from './collections-data';

const draft = (slug: string, title: string, author: string): ImportResponse => ({
  ok: true,
  via: 'caption',
  thumbnailUrl: null,
  stats: { viewCount: 1000, postedAt: '2026-10-12T12:00:00.000Z' },
  draft: {
    title,
    source: { platform: 'instagram', url: `https://www.instagram.com/p/${slug}`, author },
    totalMinutes: 20,
    servings: 2,
    ingredients: [{ name: 'Penne', quantity: 1, unit: '' }],
    steps: [{ text: 'Cook it.', timerSeconds: null, timerLabel: null }],
    nutrition: { kcal: 400, protein: 20, carbs: 50, fat: 10, fiber: null, sodium: null },
  },
});

function recipe(db: Db, slug: string, title: string, author = '@pastaqueen') {
  recordImport(db, draft(slug, title, author));
  const id = publishImport(db, `https://www.instagram.com/p/${slug}`)!;
  db.prepare('UPDATE discover_recipes SET discover_eligible = 1 WHERE id = ?').run(id);
  return db.prepare('SELECT id, rcp_id FROM discover_recipes WHERE id = ?').get(id) as { id: string; rcp_id: string };
}

let sent: { to: string; subject: string; text: string; replyTo?: string }[] = [];
let prev: SendEmail | null = null;
function captureMail() {
  sent = [];
  prev = setClaimMailer(async (to, subject, text, opts) => {
    sent.push({ to, subject, text, replyTo: opts?.replyTo });
  });
}
afterEach(() => {
  vi.unstubAllEnvs();
  if (prev) setClaimMailer(prev);
  prev = null;
});

async function setup() {
  const s = adminSetup();
  captureMail();
  const owner = await s.as('correct horse battery');
  const act = (id: string, action: string, extra: Record<string, string> = {}) =>
    owner.post(`/admin/claims/${id}/action`, { action, ...extra });
  const verify = (id: string) =>
    s.db.prepare(`UPDATE creator_requests SET verification = 'verified' WHERE id = ?`).run(id);
  return { ...s, owner, act, verify };
}

const status = (db: Db, id: string) =>
  db.prepare('SELECT status, resolution, verification FROM creator_requests WHERE id = ?').get(id) as {
    status: string;
    resolution: string | null;
    verification: string;
  };

describe('creator claims', () => {
  it('takes claims from the public form as new, with a code', async () => {
    const { app, db, owner } = await setup();
    const r = recipe(db, 'feta', 'Feta Pasta');
    const res = await app.request(`/discover/recipes/${r.id}/creator-request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'fix',
        creditTo: '@realpastaqueen',
        email: 'me@pasta.com',
        message: 'This is mine.',
      }),
    });
    expect(res.status).toBe(200);
    const row = db.prepare('SELECT * FROM creator_requests').get() as {
      id: string;
      status: string;
      source: string;
      code: string;
      message: string;
    };
    expect(row).toMatchObject({ status: 'new', source: 'app', message: 'This is mine.' });
    expect(row.code).toMatch(/^DS-[A-Z2-9]{4}$/);
    const page = await (await owner.get('/admin/claims')).text();
    expect(page).toContain('Creator');
    expect(page).toContain('Credit fix');
    expect(page).toContain(row.code);
    expect(page).toContain(`/admin/recipes?q=${r.rcp_id}`);
    expect(page).toContain('This is mine.');
  });

  it('only allows Ask for proof and Reject while unverified', async () => {
    const { db, act } = await setup();
    const r = recipe(db, 'feta', 'Feta Pasta');
    const { id } = createCreatorRequest(db, {
      recipeId: r.id,
      action: 'remove',
      creditTo: null,
      email: 'q@pasta.com',
    })!;
    db.prepare(`UPDATE creator_requests SET verification = 'unverified' WHERE id = ?`).run(id);
    const refused = await act(id, 'remove');
    expect(new URL(refused.headers.get('location')!, 'http://x').searchParams.get('err')).toBe(
      'Verify who they are first',
    );
    expect(db.prepare('SELECT status FROM discover_recipes WHERE id = ?').get(r.id)).toEqual({ status: 'live' });

    await act(id, 'ask_proof', { note: 'Please add the code to your bio.' });
    expect(status(db, id)).toEqual({ status: 'in_review', resolution: null, verification: 'pending' });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('q@pasta.com');
    expect(sent[0].replyTo).toBe('creators@dinnershelf.com');
    expect(sent[0].text).toContain(getClaim(db, id)!.code);
    expect(sent[0].text).toContain('Please add the code to your bio.');

    // Asking again while already in review still writes: they need the code.
    await act(id, 'ask_proof');
    expect(sent).toHaveLength(2);
    expect(sent[1].subject).toMatch(/^Please confirm it’s your account · CLM-/);

    await act(id, 'mark_verified');
    expect(status(db, id).verification).toBe('verified');
    expect(sent).toHaveLength(2); // no status change, no email
  });

  it('tells the claimant their request arrived, with its reference', async () => {
    const db = openDb(':memory:');
    const mail: { to: string; subject: string; text: string; replyTo?: string }[] = [];
    vi.stubEnv('DS_ADMIN_EMAIL', 'team@dinnershelf.com');
    const app = createApp({
      db,
      fetchCover: async () => null,
      sendEmail: async (to, subject, text, opts) => {
        mail.push({ to, subject, text, replyTo: opts?.replyTo });
      },
    });
    const r = recipe(db, 'feta', 'Feta Pasta');
    await app.request(`/discover/recipes/${r.id}/creator-request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'fix', creditTo: '@realpastaqueen', email: 'me@pasta.com' }),
    });
    const receipt = mail.find((m) => m.to === 'me@pasta.com')!;
    expect(receipt.subject).toMatch(/^We got your request · CLM-[0-9A-F]{6}$/);
    expect(receipt.text).toContain('“Feta Pasta”');
    expect(receipt.text).toContain('You asked us to credit it to @realpastaqueen.');
    expect(receipt.text).toContain('within 72 hours');
    // Their reply goes to the creators inbox; the team's alert replies straight to them.
    expect(receipt.replyTo).toBe('creators@dinnershelf.com');
    expect(mail.find((m) => m.to === 'team@dinnershelf.com')?.replyTo).toBe('me@pasta.com');
  });

  it('removes a recipe from Dinner Shelf and every collection, and can stop future imports', async () => {
    const { db, app, act, verify } = await setup();
    const r = recipe(db, 'feta', 'Feta Pasta');
    const col = createCollection(db, 'Pasta night');
    addItem(db, col, r.rcp_id);
    updateCollection(db, col, { status: 'live' });
    const { id } = createCreatorRequest(db, {
      recipeId: r.id,
      action: 'remove',
      creditTo: null,
      email: 'q@pasta.com',
    })!;
    verify(id);
    await act(id, 'remove', { do_not_import: '1' });
    expect(status(db, id)).toMatchObject({ status: 'resolved', resolution: 'removed' });
    expect(db.prepare('SELECT status FROM discover_recipes WHERE id = ?').get(r.id)).toEqual({ status: 'removed' });
    expect(doNotImport(db, 'instagram', '@pastaqueen')).toBe(true);
    const home = (await (await app.request('/discover')).json()) as { edits: unknown[] };
    expect(home.edits).toHaveLength(0);
    expect(sent.map((m) => m.subject)).toEqual([expect.stringContaining('Your recipe is removed')]);
    expect(
      db.prepare(`SELECT count(*) AS n FROM audit_log WHERE action = 'claim.remove' AND object_id = ?`).get(id),
    ).toEqual({ n: 1 });
    expect(claimKpis(db)).toMatchObject({ open: 0, removed: 1 });

    // Reopen puts it back in review and tells them.
    await act(id, 'reopen');
    expect(status(db, id)).toMatchObject({ status: 'in_review', resolution: null });
    expect(sent).toHaveLength(2);
  });

  it('credits with a version snapshot, offers credit, creates a page, rejects', async () => {
    const { db, act, verify } = await setup();
    const a = recipe(db, 'feta', 'Feta Pasta');
    const b = recipe(db, 'vodka', 'Vodka Rigatoni');

    const fix = createCreatorRequest(db, {
      recipeId: a.id,
      action: 'fix',
      creditTo: '@realpasta',
      email: 'f@pasta.com',
    })!.id;
    verify(fix);
    await act(fix, 'credit');
    expect(db.prepare('SELECT credit_name, verified, version FROM discover_recipes WHERE id = ?').get(a.id)).toEqual({
      credit_name: '@realpasta',
      verified: 1,
      version: 2,
    });
    expect(db.prepare('SELECT version, reason FROM recipe_versions WHERE recipe_id = ?').get(a.id)).toMatchObject({
      version: 1,
    });
    expect(status(db, fix)).toMatchObject({ status: 'resolved', resolution: 'credited' });

    const link = createCreatorRequest(db, {
      recipeId: b.id,
      action: 'fix',
      creditTo: 'https://pasta.example',
      email: 'l@pasta.com',
    })!.id;
    verify(link);
    await act(link, 'credit');
    expect(db.prepare('SELECT credit_url FROM discover_recipes WHERE id = ?').get(b.id)).toEqual({
      credit_url: 'https://pasta.example',
    });

    const rem = createCreatorRequest(db, {
      recipeId: b.id,
      action: 'remove',
      creditTo: null,
      email: 'r@pasta.com',
    })!.id;
    verify(rem);
    await act(rem, 'offer_credit');
    expect(status(db, rem).status).toBe('in_review');
    expect(sent.at(-1)!.subject).toContain('Would credit work instead?');

    const page = createCreatorRequest(db, {
      recipeId: b.id,
      action: 'claim',
      creditTo: null,
      email: 'p@pasta.com',
    })!.id;
    verify(page);
    await act(page, 'create_page');
    expect(
      db
        .prepare('SELECT verified, page_enabled FROM creators WHERE platform = ? AND handle = ?')
        .get('instagram', '@pastaqueen'),
    ).toEqual({
      verified: 1,
      page_enabled: 1,
    });
    expect(status(db, page)).toMatchObject({ status: 'resolved', resolution: 'page_created' });

    await act(rem, 'reject', { note: 'The account didn’t match.' });
    expect(status(db, rem)).toMatchObject({ status: 'resolved', resolution: 'rejected' });
    expect(sent.at(-1)!.text).toContain('The account didn’t match.');
    expect(sent.map((m) => m.to)).toEqual(['f@pasta.com', 'l@pasta.com', 'r@pasta.com', 'p@pasta.com', 'r@pasta.com']);
  });

  it('keeps an internal note, history, the JSON API and CSV', async () => {
    const { db, app, owner, act } = await setup();
    const r = recipe(db, 'feta', 'Feta Pasta');
    const { id } = createCreatorRequest(db, {
      recipeId: r.id,
      action: 'remove',
      creditTo: null,
      email: 'q@pasta.com',
      message: '=HYPERLINK("x")',
    })!;
    await act(id, 'note', { note: 'Asked on Instagram too.' });
    expect(getClaim(db, id)!.internalNote).toBe('Asked on Instagram too.');
    expect(sent).toHaveLength(0);
    db.prepare('UPDATE creator_requests SET created_at = ? WHERE id = ?').run(
      new Date(Date.now() - 80 * 3_600_000).toISOString(),
      id,
    );

    const cookie = (
      await app.request('/admin/login', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ password: 'correct horse battery' }).toString(),
      })
    ).headers
      .get('set-cookie')!
      .split(';')[0];
    const list = (await (await app.request('/admin/v1/claims?status=new', { headers: { cookie } })).json()) as {
      counts: { new: number };
      claims: { id: string; overdue: boolean }[];
    };
    expect(list.counts.new).toBe(1);
    expect(list.claims[0]).toMatchObject({ id, overdue: true });
    expect(await (await owner.get('/admin/claims')).text()).toContain('Overdue');
    const one = (await (await app.request(`/admin/v1/claims/${id}`, { headers: { cookie } })).json()) as {
      actions: string[];
      history: { action: string }[];
    };
    expect(one.actions).toEqual(['ask_proof', 'mark_verified', 'mark_unverified', 'reject', 'note']);
    expect(one.history.map((h) => h.action)).toEqual(['note', 'received']);
    const done = await app.request(`/admin/v1/claims/${id}/actions`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'reject' }),
    });
    expect(done.status).toBe(200);
    const again = await app.request(`/admin/v1/claims/${id}/actions`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'reject' }),
    });
    expect(again.status).toBe(409);

    const csv = await owner.get('/admin/v1/claims/export.csv');
    expect(csv.headers.get('content-type')).toContain('text/csv');
    const text = await csv.text();
    expect(text.split('\r\n')[0]).toContain('"claim","type","status"');
    expect(text).toContain('"rejected"');
    expect(text).toContain(`"'=HYPERLINK(""x"")"`);
    expect(await (await owner.get(`/admin/claims?status=resolved&id=${id}`)).text()).not.toContain('Overdue');
    expect(claimsCsv(db, 'new')).toBe(text.split('\r\n')[0] + '\r\n');
  });

  it('lets Support act, and keeps Editors and Analysts out', async () => {
    const { db, as } = await setup();
    const r = recipe(db, 'feta', 'Feta Pasta');
    const { id } = createCreatorRequest(db, {
      recipeId: r.id,
      action: 'remove',
      creditTo: null,
      email: 'q@pasta.com',
    })!;
    createAdmin(db, { email: 'support@dinnershelf.com', name: 'Kim', role: 'support', password: 'helping people out' });
    createAdmin(db, { email: 'editor@dinnershelf.com', name: 'Eve', role: 'editor', password: 'editing all day' });
    const support = await as('helping people out');
    expect((await support.get('/admin/claims')).status).toBe(200);
    await support.post(`/admin/claims/${id}/action`, { action: 'ask_proof' });
    expect(status(db, id).status).toBe('in_review');
    const editor = await as('editing all day');
    expect((await editor.get('/admin/claims')).status).toBe(403);
    expect((await editor.post(`/admin/claims/${id}/action`, { action: 'reject' })).status).toBe(403);
    expect((await editor.get('/admin/v1/claims')).status).toBe(403);
    const analyst = await as('numbers only please');
    expect((await analyst.get('/admin/v1/claims/export.csv')).status).toBe(403);
  });
});
