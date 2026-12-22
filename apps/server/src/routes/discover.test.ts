import { describe, expect, it } from 'vitest';

import { visibleCategories, type DiscoverHome, type DiscoverRecipe, type ImportResponse } from '@dinnershelf/shared';

import { createApp } from '../app';
import { openDb } from '../db';
import { recordImport } from '../discover';

const imported = (
  url: string,
  title: string,
  author: string,
  extra: { minutes?: number; kcal?: number; protein?: number; views?: number; ingredients?: string[] } = {},
): ImportResponse => ({
  ok: true,
  via: 'caption',
  thumbnailUrl: `https://cdn.example/${title}.jpg`,
  stats: { viewCount: extra.views ?? 1000, postedAt: '2026-10-12T12:00:00.000Z' },
  draft: {
    title,
    source: { platform: 'instagram', url, author },
    totalMinutes: extra.minutes ?? 30,
    servings: 2,
    ingredients: (extra.ingredients ?? ['Penne']).map((name) => ({ name, quantity: 1, unit: '' })),
    steps: [{ text: 'Cook it.', timerSeconds: null, timerLabel: null }],
    nutrition: { kcal: extra.kcal ?? 480, protein: extra.protein ?? 20, carbs: 50, fat: 15, fiber: null, sodium: null },
  },
});

function setup() {
  const db = openDb(':memory:');
  const app = createApp({ db, adminToken: 'admin-secret', sendEmail: async () => {} });
  const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;
  const post = (path: string, body: unknown, token?: string) =>
    app.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  recordImport(db, imported('https://www.instagram.com/p/feta', 'Feta Pasta', '@pastaqueen', { views: 2_400_000 }));
  recordImport(db, imported('https://www.instagram.com/p/vodka', 'Vodka Rigatoni', '@pastaqueen', { minutes: 25 }));
  recordImport(
    db,
    imported('https://www.instagram.com/p/tacos', 'Birria Tacos', '@tacotuesday', {
      minutes: 40,
      kcal: 610,
      protein: 36,
      ingredients: ['Beef chuck'],
    }),
  );
  return { app, db, json, post };
}

describe('discover', () => {
  it('finds what to cook from what you have, closest to complete first', async () => {
    const { app, db, json, post } = setup();
    recordImport(
      db,
      imported('https://www.instagram.com/p/orzo', 'Lemon Orzo', '@pastaqueen', {
        ingredients: ['Orzo', 'Lemons, juiced', 'Garlic', 'Salt'],
      }),
    );
    for (const p of ['feta', 'tacos', 'orzo']) await post('/discover/publish', { url: `https://www.instagram.com/p/${p}` });

    const res = await json<{ items: { title: string; match?: { have: number; total: number; missing: string[] } }[] }>(
      app.request('/discover/list?have=lemon,garlic,beef'),
    );
    expect(res.items.map((i) => [i.title, i.match])).toEqual([
      ['Birria Tacos', { have: 1, total: 1, missing: [] }],
      ['Lemon Orzo', { have: 2, total: 3, missing: ['orzo'] }],
    ]);
    const { ingredients } = await json<{ ingredients: string[] }>(app.request('/discover/ingredients'));
    expect(ingredients).toEqual(expect.arrayContaining(['penne', 'beef chuck', 'orzo']));
    expect(ingredients).not.toContain('salt');
  });

  it('shows only recipes someone saved', async () => {
    const { app, json, post } = setup();
    expect((await json<DiscoverHome>(app.request('/discover'))).trending).toEqual([]);

    await post('/discover/publish', { url: 'https://www.instagram.com/p/feta' });
    await post('/discover/publish', { url: 'https://www.instagram.com/p/tacos' });
    const home = await json<DiscoverHome>(app.request('/discover'));
    expect(home.trending.map((r) => r.title)).toEqual(['Feta Pasta', 'Birria Tacos']);
    expect(home.trending[0]).toMatchObject({ creator: '@pastaqueen', viewCount: 2_400_000, saveCount: 1, kcal: 480 });
    expect(home.quick.map((r) => r.title)).toEqual(['Feta Pasta']);
    expect(home.creators.map((c) => c.handle).sort()).toEqual(['@pastaqueen', '@tacotuesday']);
    // Empty categories get no pill in the app.
    expect(home.categoryCounts).toEqual({
      trending: 2,
      quick: 1,
      high_protein: 1,
      light: 1,
      vegetarian: 1,
      air_fryer: 0,
    });
    expect(visibleCategories(home.categoryCounts, 'trending')).not.toContain('air_fryer');
    expect(visibleCategories(home.categoryCounts, 'air_fryer')).toContain('air_fryer');
  });

  it('filters, searches and credits', async () => {
    const { app, json, post } = setup();
    for (const p of ['feta', 'vodka', 'tacos'])
      await post('/discover/publish', { url: `https://www.instagram.com/p/${p}` });
    const list = (q: string) => json<{ items: { title: string }[] }>(app.request(`/discover/list?${q}`));
    expect((await list('category=vegetarian')).items.map((r) => r.title).sort()).toEqual([
      'Feta Pasta',
      'Vodka Rigatoni',
    ]);
    expect((await list('category=high_protein')).items.map((r) => r.title)).toEqual(['Birria Tacos']);
    expect((await list('sort=quickest')).items[0].title).toBe('Vodka Rigatoni');
    expect((await list('q=beef')).items.map((r) => r.title)).toEqual(['Birria Tacos']);
    // Every word counts, in any order and across title, creator and ingredients.
    expect((await list('q=beef%20birria')).items.map((r) => r.title)).toEqual(['Birria Tacos']);
    expect((await list('q=beef%20feta')).items).toEqual([]);
    expect((await list('limit=2')).items).toHaveLength(2);
    expect((await list('creator=instagram:@pastaqueen')).items).toHaveLength(2);

    const { items } = await list('q=feta');
    const { recipe } = await json<{ recipe: DiscoverRecipe }>(
      app.request(`/discover/recipes/${(items[0] as { id?: string }).id}`),
    );
    expect(recipe).toMatchObject({
      creatorRecipeCount: 2,
      creditUrl: 'https://www.instagram.com/p/feta',
      verified: false,
    });
    expect(recipe.moreFromCreator.map((r) => r.title)).toEqual(['Vodka Rigatoni']);
  });

  it('removes a recipe for good once its creator confirms', async () => {
    const { app, db, json, post } = setup();
    const { id } = await json<{ id: string }>(post('/discover/publish', { url: 'https://www.instagram.com/p/feta' }));
    expect((await post(`/discover/recipes/${id}/creator-request`, { action: 'remove', email: 'nope' })).status).toBe(
      400,
    );
    expect(
      (await post(`/discover/recipes/${id}/creator-request`, { action: 'remove', email: 'q@pasta.com' })).status,
    ).toBe(200);

    expect((await app.request('/admin/creator-requests')).status).toBe(404);
    const admin = { Authorization: 'Bearer admin-secret' };
    const { requests } = await json<{ requests: { id: string }[] }>(
      app.request('/admin/creator-requests', { headers: admin }),
    );
    await app.request(`/admin/creator-requests/${requests[0].id}`, {
      method: 'POST',
      headers: { ...admin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ approve: true }),
    });
    expect((await app.request(`/discover/recipes/${id}`)).status).toBe(404);

    // Imported and saved again later: still gone.
    recordImport(db, imported('https://www.instagram.com/p/feta', 'Feta Pasta', '@pastaqueen'));
    expect(
      (await json<{ id: string | null }>(post('/discover/publish', { url: 'https://www.instagram.com/p/feta' }))).id,
    ).toBeNull();
  });

  it('fixes the credit to a site the creator names', async () => {
    const { app, json, post } = setup();
    const { id } = await json<{ id: string }>(post('/discover/publish', { url: 'https://www.instagram.com/p/feta' }));
    await post(`/discover/recipes/${id}/creator-request`, {
      action: 'fix',
      creditTo: 'https://pastaqueen.com',
      email: 'q@pasta.com',
    });
    const admin = { Authorization: 'Bearer admin-secret', 'Content-Type': 'application/json' };
    const { requests } = await json<{ requests: { id: string }[] }>(
      app.request('/admin/creator-requests', { headers: admin }),
    );
    await app.request(`/admin/creator-requests/${requests[0].id}`, {
      method: 'POST',
      headers: admin,
      body: '{"approve":true}',
    });
    const { recipe } = await json<{ recipe: DiscoverRecipe }>(app.request(`/discover/recipes/${id}`));
    expect(recipe).toMatchObject({ creditUrl: 'https://pastaqueen.com', creator: '@pastaqueen', verified: true });
  });

  it('builds Edits and follows creators for signed-in people', async () => {
    const { app, db, json, post } = setup();
    const a = await json<{ id: string }>(post('/discover/publish', { url: 'https://www.instagram.com/p/feta' }));
    const b = await json<{ id: string }>(post('/discover/publish', { url: 'https://www.instagram.com/p/tacos' }));
    const admin = { Authorization: 'Bearer admin-secret', 'Content-Type': 'application/json' };
    const edit = await json<{ id: string }>(
      app.request('/admin/edits', {
        method: 'POST',
        headers: admin,
        body: JSON.stringify({ title: 'Weeknight wins', blurb: 'Fast.', recipeIds: [b.id, a.id] }),
      }),
    );
    const detail = await json<{ edit: { number: number; recipes: { title: string }[]; creatorCount: number } }>(
      app.request(`/discover/edits/${edit.id}`),
    );
    expect(detail.edit).toMatchObject({ number: 1, creatorCount: 2 });
    expect(detail.edit.recipes.map((r) => r.title)).toEqual(['Birria Tacos', 'Feta Pasta']);

    expect((await post('/discover/follow', { creator: 'instagram:@tacotuesday', on: true })).status).toBe(401);
    db.prepare(`INSERT INTO users (id, email, created_at) VALUES ('u1', 'a@b.co', '2026-01-01')`).run();
    db.prepare(
      `INSERT INTO sessions VALUES ('${(await import('node:crypto')).createHash('sha256').update('tok').digest('hex')}', 'u1', 'x', 'x')`,
    ).run();
    await post('/discover/follow', { creator: 'instagram:@tacotuesday', on: true }, 'tok');
    const home = await json<DiscoverHome>(app.request('/discover', { headers: { Authorization: 'Bearer tok' } }));
    expect(home.creators[0]).toMatchObject({ handle: '@tacotuesday', following: true });
  });
});
