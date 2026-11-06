import { describe, expect, it } from 'vitest';

import { MARK, adminKit } from './recipes-testkit';

const TT = (id: string) => `https://www.tiktok.com/@cookwithmaya/video/${id}`;

type Item = { rcpId: string; title: string; status: string; saves: number };
type Recipe = {
  rcpId: string;
  title: string;
  status: string;
  discoverEligible: boolean;
  createdVia: string;
  version: number;
  saves: number;
  savesLast30Days: number[];
  inMealPlans: number;
  cooked: number;
  links: { key: string; saves: number }[];
  versions: { version: number; reason: string }[];
  openClaim: { id: string } | null;
  mergedInto: string | null;
  ingredients: { name: string; quantity: number | null; unit: string }[];
  steps: { text: string }[];
};

/** A library of three admin-imported recipes (status needs_review). */
async function library() {
  const k = adminKit();
  k.posts.set(TT('111'), { caption: `Gochujang Salmon ${MARK}` });
  k.posts.set(TT('222'), { caption: `Lemon Pasta ${MARK}`, author: '@pastaqueen' });
  k.posts.set('https://www.youtube.com/shorts/abcdefgh', { caption: `Miso Soup ${MARK}`, author: '@soupdad' });
  const owner = await k.as('owner');
  const rcp: Record<string, string> = {};
  for (const [name, url] of [
    ['salmon', TT('111')],
    ['pasta', TT('222')],
    ['soup', 'https://www.youtube.com/shorts/abcdefgh'],
  ]) {
    const res = await owner.json('POST', '/admin/v1/import/resolve', { url });
    const body = (await res.json()) as { result: string; recipe: { rcpId: string } };
    expect(body.result).toBe('created');
    rcp[name] = body.recipe.rcpId;
  }
  const idOf = (r: string) =>
    (k.db.prepare('SELECT id FROM discover_recipes WHERE rcp_id = ?').get(r) as { id: string }).id;
  k.db.prepare('UPDATE discover_recipes SET save_count = ? WHERE rcp_id = ?').run(30, rcp.pasta);
  k.db.prepare('UPDATE discover_recipes SET save_count = ? WHERE rcp_id = ?').run(10, rcp.salmon);
  return { ...k, owner, rcp, idOf };
}

const list = async (get: (p: string) => Promise<Response>, query = '') =>
  ((await (await get(`/admin/v1/recipes${query}`)).json()) as { total: number; items: Item[] }).items;

const detail = async (get: (p: string) => Promise<Response>, rcp: string) =>
  ((await (await get(`/admin/v1/recipes/${rcp}`)).json()) as { recipe: Recipe }).recipe;

describe('A3 recipe library: finding a recipe', () => {
  it('lists most saved first and searches by title, rcp_id, author and any link to the post', async () => {
    const { owner, rcp } = await library();
    expect((await list(owner.get)).map((i) => i.title)).toEqual(['Lemon Pasta', 'Gochujang Salmon', 'Miso Soup']);
    expect((await list(owner.get, '?q=salmon')).map((i) => i.rcpId)).toEqual([rcp.salmon]);
    expect((await list(owner.get, `?q=${rcp.soup}`)).map((i) => i.title)).toEqual(['Miso Soup']);
    expect((await list(owner.get, '?q=pastaqueen')).map((i) => i.rcpId)).toEqual([rcp.pasta]);
    // A different spelling of the same post: tracking, mobile host, no www.
    const variant = encodeURIComponent('https://m.tiktok.com/@cookwithmaya/video/111?is_from_webapp=1&_r=1');
    expect((await list(owner.get, `?q=${variant}`)).map((i) => i.rcpId)).toEqual([rcp.salmon]);
    expect(await list(owner.get, '?q=nothing-like-this')).toEqual([]);
  });

  it('filters by status and platform', async () => {
    const { owner, rcp } = await library();
    expect((await list(owner.get, '?status=needs_review')).length).toBe(3);
    await owner.post(`/admin/recipes/${rcp.pasta}/approve`);
    expect((await list(owner.get, '?status=live')).map((i) => i.rcpId)).toEqual([rcp.pasta]);
    expect((await list(owner.get, '?status=needs_review')).length).toBe(2);
    expect((await list(owner.get, '?platform=youtube')).map((i) => i.rcpId)).toEqual([rcp.soup]);
    expect((await list(owner.get, '?platform=tiktok&status=live')).map((i) => i.rcpId)).toEqual([rcp.pasta]);
    expect(await list(owner.get, '?status=failed')).toEqual([]);
  });

  it('renders the page with tabs, the table and the selected recipe', async () => {
    const { owner, rcp } = await library();
    const html = await (await owner.get(`/admin/recipes?id=${rcp.salmon}`)).text();
    expect(html).toContain('Recipe');
    expect(html).toContain('Needs review');
    expect(html).toContain('Gochujang Salmon');
    expect(html).toContain('In meal plans');
    expect(html).toContain('→ 1 recipe');
    const searched = await (await owner.get('/admin/recipes?q=pasta')).text();
    expect(searched).toContain('Lemon Pasta');
    expect(searched).not.toContain('Miso Soup');
  });
});

describe('A3 recipe card', () => {
  it('shows saves by day and by link, meal plans, cooks, and an open claim', async () => {
    const { db, owner, rcp, idOf } = await library();
    const id = idOf(rcp.salmon);
    const today = new Date().toISOString().slice(0, 10);
    db.prepare('INSERT INTO import_links (key, recipe_id, created_at) VALUES (?, ?, ?)').run('tiktok:999', id, today);
    db.prepare(
      `INSERT INTO recipe_saves (recipe_id, day, link_key, saved_from, count) VALUES (?, ?, 'tiktok:111', 'share', 4),
       (?, ?, 'tiktok:999', 'share', 2), (?, '2020-01-01', 'tiktok:111', 'share', 4)`,
    ).run(id, today, id, today, id);
    const event = db.prepare(`INSERT INTO app_events (at, subject, name, recipe_id) VALUES (?, 'u1', ?, ?)`);
    event.run(today, 'meal_planned', id);
    event.run(today, 'meal_planned', rcp.salmon);
    event.run(today, 'cook_finished', id);
    db.prepare(
      `INSERT INTO creator_requests (id, recipe_id, action, email, code, status, created_at)
       VALUES ('claim-1', ?, 'remove', 'maya@example.com', '123456', 'new', ?)`,
    ).run(id, today);

    const r = await detail(owner.get, rcp.salmon);
    expect(r.savesLast30Days).toHaveLength(30);
    expect(r.savesLast30Days.at(-1)).toBe(6);
    expect(r.inMealPlans).toBe(2);
    expect(r.cooked).toBe(1);
    expect([...r.links].sort((a, b) => a.key.localeCompare(b.key))).toEqual([
      { key: 'tiktok:111', saves: 8 },
      { key: 'tiktok:999', saves: 2 },
    ]);
    expect(r.openClaim?.id).toBe('claim-1');
    const html = await (await owner.get(`/admin/recipes?id=${rcp.salmon}`)).text();
    expect(html).toContain('/admin/claims/claim-1');
    expect(html).toContain('2 links → 1 recipe');
  });

  it('answers 404 for an unknown rcp_id', async () => {
    const { owner } = await library();
    expect((await owner.get('/admin/v1/recipes/rcp_00000000')).status).toBe(404);
  });
});

describe('A3 actions', () => {
  it('approves, hides, unhides and toggles Discover, each in the audit log', async () => {
    const { db, owner, rcp } = await library();
    const status = async () => (await detail(owner.get, rcp.salmon)).status;
    expect((await owner.post(`/admin/recipes/${rcp.salmon}/approve`)).headers.get('location')).toContain('ok=');
    expect(await status()).toBe('live');
    await owner.post(`/admin/recipes/${rcp.salmon}/hide`);
    expect(await status()).toBe('hidden');
    expect((await list(owner.get)).find((i) => i.rcpId === rcp.salmon)?.status).toBe('hidden');
    await owner.post(`/admin/recipes/${rcp.salmon}/unhide`);
    expect(await status()).toBe('live');
    expect((await detail(owner.get, rcp.salmon)).discoverEligible).toBe(true);
    await owner.post(`/admin/recipes/${rcp.salmon}/eligible`, { on: '0' });
    expect((await detail(owner.get, rcp.salmon)).discoverEligible).toBe(false);
    const actions = (
      db
        .prepare(`SELECT action FROM audit_log WHERE object_type = 'recipe' AND object_id = ? ORDER BY id`)
        .all(rcp.salmon) as {
        action: string;
      }[]
    ).map((a) => a.action);
    expect(actions).toEqual([
      'import.create',
      'recipe.approve',
      'recipe.hide',
      'recipe.unhide',
      'recipe.discover_eligible',
    ]);
  });

  it('edits through the form into a new version, keeping the rcp_id', async () => {
    const { db, owner, rcp, idOf } = await library();
    const res = await owner.post(`/admin/recipes/${rcp.salmon}/edit`, {
      title: 'Sticky Gochujang Salmon',
      servings: '4',
      minutes: '30',
      ingredients: '2 | salmon fillets\n1 tbsp | gochujang\n | salt',
      steps: 'Mix the glaze.\n\nBake 12 minutes.',
      kcal: '480',
      protein: '35',
      carbs: '20',
      fat: '18',
    });
    expect(res.status).toBe(302);
    const r = await detail(owner.get, rcp.salmon);
    expect(r.rcpId).toBe(rcp.salmon);
    expect(r.title).toBe('Sticky Gochujang Salmon');
    expect(r.version).toBe(2);
    expect(r.ingredients.map((i) => [i.quantity, i.unit, i.name])).toEqual([
      [2, '', 'salmon fillets'],
      [1, 'tbsp', 'gochujang'],
      [null, '', 'salt'],
    ]);
    expect(r.steps.map((s) => s.text)).toEqual(['Mix the glaze.', 'Bake 12 minutes.']);
    expect(r.versions.map((v) => [v.version, v.reason])).toEqual([[1, 'edit']]);
    const old = db.prepare('SELECT data FROM recipe_versions WHERE recipe_id = ?').get(idOf(rcp.salmon)) as {
      data: string;
    };
    expect(JSON.parse(old.data).title).toBe('Gochujang Salmon');
  });

  it('edits and changes status over the JSON API, refusing what it can’t do', async () => {
    const { owner, rcp } = await library();
    const res = await owner.json('PATCH', `/admin/v1/recipes/${rcp.pasta}`, {
      title: 'Lemon Ricotta Pasta',
      status: 'live',
      discoverEligible: false,
    });
    expect(res.status).toBe(200);
    const r = ((await res.json()) as { recipe: Recipe }).recipe;
    expect([r.title, r.status, r.discoverEligible, r.version]).toEqual(['Lemon Ricotta Pasta', 'live', false, 2]);
    expect((await owner.json('PATCH', `/admin/v1/recipes/${rcp.pasta}`, { status: 'removed' })).status).toBe(400);
    expect((await owner.json('PATCH', '/admin/v1/recipes/rcp_00000000', { status: 'live' })).status).toBe(400);
  });

  it('re-parses into a new version with the same rcp_id, and says when the source fails', async () => {
    const { db, owner, posts, rcp } = await library();
    posts.set(TT('111'), { caption: `Gochujang Salmon Bowls ${MARK}` });
    const res = await owner.json('POST', `/admin/v1/recipes/${rcp.salmon}/reparse`);
    expect(res.status).toBe(200);
    const r = ((await res.json()) as { recipe: Recipe }).recipe;
    expect([r.rcpId, r.title, r.version]).toEqual([rcp.salmon, 'Gochujang Salmon Bowls', 2]);
    expect(r.versions[0]?.reason).toBe('reparse');

    posts.set(TT('111'), { caption: 'x', failTimes: 99 });
    const failed = await owner.post(`/admin/recipes/${rcp.salmon}/reparse`);
    expect(failed.headers.get('location')).toContain('err=');
    expect((await detail(owner.get, rcp.salmon)).version).toBe(2);
    const last = db.prepare(`SELECT action FROM audit_log WHERE object_id = ? ORDER BY id DESC`).get(rcp.salmon) as {
      action: string;
    };
    expect(last.action).toBe('recipe.reparse_failed');
  });

  it('merges a duplicate: links, saves and collection spots move, the duplicate points at the target', async () => {
    const { db, owner, rcp, idOf } = await library();
    const salmon = idOf(rcp.salmon);
    const pasta = idOf(rcp.pasta);
    db.prepare(
      `INSERT INTO recipe_saves (recipe_id, day, link_key, saved_from, count) VALUES
       (?, '2026-11-01', 'tiktok:111', 'share', 3), (?, '2026-11-01', 'tiktok:111', 'share', 2),
       (?, '2026-11-02', 'tiktok:222', 'share', 5)`,
    ).run(salmon, pasta, pasta);
    db.prepare(
      `INSERT INTO edits (id, number, title, blurb, published_at) VALUES ('e1', 1, 'Weeknight', '', '2026-11-01')`,
    ).run();
    db.prepare(
      `INSERT INTO edits (id, number, title, blurb, published_at) VALUES ('e2', 2, 'Pasta', '', '2026-11-01')`,
    ).run();
    db.prepare(
      `INSERT INTO edit_recipes (edit_id, recipe_id, position) VALUES ('e1', ?, 0), ('e1', ?, 1), ('e2', ?, 0)`,
    ).run(salmon, pasta, pasta);

    const res = await owner.json('POST', `/admin/v1/recipes/${rcp.pasta}/merge`, { into: rcp.salmon });
    expect(res.status).toBe(200);
    const target = ((await res.json()) as { recipe: Recipe }).recipe;
    expect(target.saves).toBe(40);
    expect(target.links.map((l) => l.key).sort()).toEqual(['tiktok:111', 'tiktok:222']);
    expect(target.links.find((l) => l.key === 'tiktok:111')?.saves).toBe(5);
    expect(
      (db.prepare('SELECT count(*) AS n FROM recipe_saves WHERE recipe_id = ?').get(pasta) as { n: number }).n,
    ).toBe(0);
    const spots = db.prepare('SELECT edit_id, recipe_id, position FROM edit_recipes ORDER BY edit_id').all();
    expect(spots).toEqual([
      { edit_id: 'e1', recipe_id: salmon, position: 0 },
      { edit_id: 'e2', recipe_id: salmon, position: 0 },
    ]);
    const dup = await detail(owner.get, rcp.pasta);
    expect([dup.mergedInto, dup.status, dup.saves]).toEqual([rcp.salmon, 'hidden', 0]);
    expect((await list(owner.get)).map((i) => i.rcpId)).not.toContain(rcp.pasta);
    // The duplicate's link now finds the target.
    expect((await list(owner.get, `?q=${encodeURIComponent(TT('222'))}`)).map((i) => i.rcpId)).toEqual([rcp.salmon]);
    // Merging again, or into itself, is refused.
    expect((await owner.json('POST', `/admin/v1/recipes/${rcp.pasta}/merge`, { into: rcp.salmon })).status).toBe(400);
    expect((await owner.json('POST', `/admin/v1/recipes/${rcp.soup}/merge`, { into: rcp.soup })).status).toBe(400);
    const form = await owner.post(`/admin/recipes/${rcp.soup}/merge`, { target: rcp.salmon });
    expect(form.headers.get('location')).toContain(`/admin/recipes?id=${rcp.salmon}&ok=`);
    expect((await detail(owner.get, rcp.soup)).mergedInto).toBe(rcp.salmon);
  });
});

describe('A3 roles', () => {
  it('lets Support look but not change, keeps Analysts out, lets Editors act', async () => {
    const k = await library();
    const support = await k.as('support');
    expect((await support.get('/admin/recipes')).status).toBe(200);
    expect((await support.get(`/admin/v1/recipes/${k.rcp.salmon}`)).status).toBe(200);
    expect((await support.post(`/admin/recipes/${k.rcp.salmon}/approve`)).status).toBe(403);
    expect((await support.json('PATCH', `/admin/v1/recipes/${k.rcp.salmon}`, { status: 'live' })).status).toBe(403);
    expect((await support.json('POST', `/admin/v1/recipes/${k.rcp.salmon}/merge`, { into: k.rcp.pasta })).status).toBe(
      403,
    );
    const page = await (await support.get(`/admin/recipes?id=${k.rcp.salmon}`)).text();
    expect(page).not.toContain('/approve');

    const analyst = await k.as('analyst');
    expect((await analyst.get('/admin/recipes')).status).toBe(403);
    expect((await analyst.get('/admin/v1/recipes')).status).toBe(403);

    const editor = await k.as('editor');
    expect((await editor.post(`/admin/recipes/${k.rcp.salmon}/approve`)).status).toBe(302);
    expect((await detail(editor.get, k.rcp.salmon)).status).toBe('live');
  });
});
