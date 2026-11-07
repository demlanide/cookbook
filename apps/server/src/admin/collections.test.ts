import { describe, expect, it } from 'vitest';

import type { DiscoverHome, ImportResponse } from '@dinnershelf/shared';

import type { Db } from '../db';
import { publishImport, recordImport } from '../discover';

import { adminSetup } from './admin.test';
import { createAdmin } from './auth';
import {
  addItem,
  candidates,
  collectionItems,
  createCollection,
  listCollections,
  updateCollection,
} from './collections-data';
import { collectionStats, orderedEdits, publishDue, recomputeScores, scoreOf, setRankMode } from './collections-rank';

const draft = (slug: string, title: string, author: string): ImportResponse => ({
  ok: true,
  via: 'caption',
  thumbnailUrl: `https://cdn.example/${slug}.jpg`,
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

/** A live, Discover-eligible recipe; returns its rcp_id. */
function recipe(db: Db, slug: string, title: string, author = '@cook') {
  recordImport(db, draft(slug, title, author));
  const id = publishImport(db, `https://www.instagram.com/p/${slug}`)!;
  db.prepare('UPDATE discover_recipes SET discover_eligible = 1 WHERE id = ?').run(id);
  return db.prepare('SELECT id, rcp_id FROM discover_recipes WHERE id = ?').get(id) as { id: string; rcp_id: string };
}

/** A collection that is live, with these recipes, published `hoursAgo`. */
function liveCollection(db: Db, title: string, recipes: string[], hoursAgo = 100) {
  const id = createCollection(db, title);
  recipes.forEach((r) => expect(addItem(db, id, r)).toBeNull());
  expect(updateCollection(db, id, { status: 'live' })).toBeNull();
  db.prepare('UPDATE edits SET published_at = ? WHERE id = ?').run(
    new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
    id,
  );
  return id;
}

function views(db: Db, collectionId: string, n: number) {
  const add = db.prepare(
    `INSERT INTO app_events (at, subject, name, collection_id) VALUES (?, 's', 'discover_collection_view', ?)`,
  );
  for (let i = 0; i < n; i++) add.run(new Date().toISOString(), collectionId);
}

function saves(db: Db, collectionId: string, recipeId: string, n: number) {
  db.prepare(`INSERT INTO recipe_saves (recipe_id, day, link_key, saved_from, count) VALUES (?, ?, '', ?, ?)`).run(
    recipeId,
    new Date().toISOString().slice(0, 10),
    `discover:${collectionId}`,
    n,
  );
}

type App = ReturnType<typeof adminSetup>['app'];

/** The session cookie for a sign-in, for JSON calls (adminSetup's helper posts forms). */
async function cookieOf(app: App, password: string) {
  const res = await app.request('/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ password }).toString(),
  });
  return res.headers.get('set-cookie')?.split(';')[0] ?? '';
}

describe('collection score and order', () => {
  it('scores saves per view plus reach, none without views', () => {
    expect(scoreOf(0, 0)).toBeNull();
    expect(scoreOf(100, 10)).toBe(13); // 0.7·10 + 3·2
    expect(scoreOf(1000, 50)).toBe(12.5); // 0.7·5 + 3·3
  });

  it('orders by hand or by score, a fresh one first for 48 hours', () => {
    const { db } = adminSetup();
    const a = recipe(db, 'a', 'Apple Crumble');
    const b = recipe(db, 'b', 'Bean Chili');
    const low = liveCollection(db, 'Low scorer', [a.rcp_id]);
    const high = liveCollection(db, 'High scorer', [b.rcp_id]);
    const fresh = liveCollection(db, 'Brand new', [a.rcp_id], 2);
    const old = liveCollection(db, 'Old, no views', [b.rcp_id], 100);
    views(db, low, 100);
    saves(db, low, a.id, 2);
    views(db, high, 100);
    saves(db, high, b.id, 30);
    expect(collectionStats(db, high)).toEqual({ views: 100, saves: 30, score: 27 });

    recomputeScores(db);
    setRankMode(db, 'auto');
    expect(orderedEdits(db)).toEqual([fresh, high, low, old]);
    // Past 48 hours with still no views, it falls behind the scored ones (then newest first).
    expect(orderedEdits(db, { now: Date.now() + 49 * 3_600_000 })).toEqual([high, low, old, fresh]);

    setRankMode(db, 'manual');
    db.prepare('UPDATE edits SET manual_rank = CASE id WHEN ? THEN 1 WHEN ? THEN 2 ELSE NULL END').run(old, low);
    expect(orderedEdits(db)).toEqual([old, low, fresh, high]);
  });

  it('puts scheduled collections live when their time comes', () => {
    const { db } = adminSetup();
    const a = recipe(db, 'a', 'Apple Crumble');
    const id = createCollection(db, 'Sunday baking');
    addItem(db, id, a.rcp_id);
    expect(updateCollection(db, id, { status: 'scheduled' })).toBe('Pick when it goes live');
    const at = new Date(Date.now() + 3_600_000).toISOString();
    expect(updateCollection(db, id, { status: 'scheduled', publish_at: at })).toBeNull();
    expect(publishDue(db)).toBe(0);
    expect(publishDue(db, Date.now() + 2 * 3_600_000)).toBe(1);
    expect(db.prepare('SELECT status, published_at FROM edits WHERE id = ?').get(id)).toEqual({
      status: 'live',
      published_at: at,
    });
  });
});

describe('collections screen', () => {
  it('shows only live collections in Discover, in the chosen order', async () => {
    const { db, app, as } = adminSetup();
    const owner = await as('correct horse battery');
    const a = recipe(db, 'a', 'Apple Crumble');
    const b = recipe(db, 'b', 'Bean Chili');
    const first = liveCollection(db, 'First up', [a.rcp_id]);
    const second = liveCollection(db, 'Second', [b.rcp_id]);
    const hidden = createCollection(db, 'Still a draft');
    addItem(db, hidden, a.rcp_id);

    const cookie = await cookieOf(app, 'correct horse battery');
    const put = (path: string, body: unknown) =>
      app.request(path, {
        method: 'PUT',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    expect((await put('/admin/v1/discover-collections/order', { ids: [second, first, hidden] })).status).toBe(200);

    const home = (await (await app.request('/discover')).json()) as DiscoverHome;
    expect(home.edits.map((e) => e.title)).toEqual(['Second', 'First up']);
    expect((await app.request(`/discover/edits/${hidden}`)).status).toBe(404);
    expect((await app.request(`/discover/edits/${second}`)).status).toBe(200);

    // The arrows on the page move one up.
    await owner.post(`/admin/collections/${first}/move`, { dir: 'up' });
    expect(((await (await app.request('/discover')).json()) as DiscoverHome).edits.map((e) => e.title)).toEqual([
      'First up',
      'Second',
    ]);

    // Auto: the one with the better score goes first.
    views(db, second, 50);
    saves(db, second, b.id, 20);
    views(db, first, 50);
    recomputeScores(db);
    expect((await put('/admin/v1/discover/mode', { mode: 'auto' })).status).toBe(200);
    expect(((await (await app.request('/discover')).json()) as DiscoverHome).edits.map((e) => e.title)).toEqual([
      'Second',
      'First up',
    ]);

    const page = await (await owner.get(`/admin/collections?id=${second}`)).text();
    expect(page).toContain('Collections');
    expect(page).toContain('Auto by score');
    expect(page).toContain('50 views · 20 saves');
    expect(page).toContain('Still a draft');
  });

  it('edits a collection: fields, status, recipes, search and the removed banner', async () => {
    const { db, app, as } = adminSetup();
    const owner = await as('correct horse battery');
    const a = recipe(db, 'a', 'Apple Crumble', '@baker');
    const b = recipe(db, 'b', 'Bean Chili', '@chili');
    const c = recipe(db, 'c', 'Carrot Cake', '@baker');
    recipe(db, 'd', 'Date Squares', '@baker');
    db.prepare(`UPDATE discover_recipes SET discover_eligible = 0 WHERE title = 'Date Squares'`).run();
    saves(db, 'x', c.id, 9); // saved a lot this week: suggested first

    const created = await owner.post('/admin/collections/new');
    const id = new URL(created.headers.get('location')!, 'http://x').searchParams.get('id')!;
    expect(db.prepare('SELECT status FROM edits WHERE id = ?').get(id)).toEqual({ status: 'draft' });

    expect(candidates(db, id, '').map((x) => x.title)).toEqual(['Carrot Cake', 'Apple Crumble', 'Bean Chili']);
    expect(candidates(db, id, '@baker').map((x) => x.title)).toEqual(['Carrot Cake', 'Apple Crumble']);
    expect(candidates(db, id, b.rcp_id).map((x) => x.title)).toEqual(['Bean Chili']);

    for (const r of [a.rcp_id, b.rcp_id, c.rcp_id]) await owner.post(`/admin/collections/${id}/items`, { recipe: r });
    const notEligible = await owner.post(`/admin/collections/${id}/items`, { recipe: 'Date Squares' });
    expect(new URL(notEligible.headers.get('location')!, 'http://x').searchParams.get('err')).toContain(
      'isn’t a live, Discover-eligible recipe',
    );
    await owner.post(`/admin/collections/${id}/items/${c.id}/up`);
    await owner.post(`/admin/collections/${id}/items/${a.id}/remove`);
    expect(collectionItems(db, id).map((i) => i.title)).toEqual(['Carrot Cake', 'Bean Chili']);

    const saved = await owner.post(`/admin/collections/${id}`, {
      title: 'Cozy weekend',
      slug: 'cozy-weekend',
      blurb: 'Slow food.',
      status: 'live',
    });
    expect(saved.headers.get('location')).toContain('ok=Saved');
    expect(db.prepare('SELECT title, slug, status FROM edits WHERE id = ?').get(id)).toEqual({
      title: 'Cozy weekend',
      slug: 'cozy-weekend',
      status: 'live',
    });

    // A recipe taken down drops out of the public collection and shows as removed in the editor.
    db.prepare(`UPDATE discover_recipes SET status = 'removed' WHERE id = ?`).run(b.id);
    const detail = (await (await app.request(`/discover/edits/${id}`)).json()) as {
      edit: { recipes: { title: string }[] };
    };
    expect(detail.edit.recipes.map((r) => r.title)).toEqual(['Carrot Cake']);
    const page = await (await owner.get(`/admin/collections?id=${id}`)).text();
    expect(page).toContain('1 recipe removed');
    expect(listCollections(db).find((x) => x.id === id)).toMatchObject({
      recipeCount: 1,
      dropped: 1,
      slug: 'cozy-weekend',
    });

    // JSON API: create, patch, items.
    const cookie = await cookieOf(app, 'correct horse battery');
    const api = (method: string, path: string, body?: unknown) =>
      app.request(path, {
        method,
        headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    const made = (await (await api('POST', '/admin/v1/discover-collections', { title: 'Lunchbox' })).json()) as {
      id: string;
    };
    expect(
      (await api('PUT', `/admin/v1/discover-collections/${made.id}/items`, { rcp_ids: [c.rcp_id, a.rcp_id] })).status,
    ).toBe(200);
    const bad = await api('PATCH', `/admin/v1/discover-collections/${made.id}`, { slug: 'cozy-weekend' });
    expect(bad.status).toBe(400);
    expect((await api('PATCH', `/admin/v1/discover-collections/${made.id}`, { status: 'live' })).status).toBe(200);
    const one = (await (await api('GET', `/admin/v1/discover-collections/${made.id}`)).json()) as {
      collection: { status: string; items: { rcp_id: string }[] };
    };
    expect(one.collection.status).toBe('live');
    expect(one.collection.items.map((i) => i.rcp_id)).toEqual([c.rcp_id, a.rcp_id]);
    const audits = db.prepare(`SELECT count(*) AS n FROM audit_log WHERE object_type = 'collection'`).get() as {
      n: number;
    };
    expect(audits.n).toBeGreaterThan(5);
  });

  it('lets an analyst look but not change, and an editor change', async () => {
    const { db, app, as } = adminSetup();
    const id = createCollection(db, 'Look only');
    const analyst = await as('numbers only please');
    expect((await analyst.get('/admin/collections')).status).toBe(403);
    createAdmin(db, { email: 'editor@dinnershelf.com', name: 'Eve', role: 'editor', password: 'editing all day' });
    const editor = await as('editing all day');
    expect((await editor.get('/admin/collections')).status).toBe(200);
    expect(
      (await editor.post(`/admin/collections/${id}`, { title: 'Renamed by editor', status: 'draft' })).status,
    ).toBe(302);
    expect(db.prepare('SELECT title FROM edits WHERE id = ?').get(id)).toEqual({ title: 'Renamed by editor' });
    expect(
      (
        await app.request('/admin/v1/discover/mode', {
          method: 'PUT',
          headers: { cookie: await cookieOf(app, 'numbers only please'), 'content-type': 'application/json' },
          body: JSON.stringify({ mode: 'auto' }),
        })
      ).status,
    ).toBe(403);
  });
});
