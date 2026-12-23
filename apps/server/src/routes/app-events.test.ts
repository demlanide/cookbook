import { describe, expect, it, vi } from 'vitest';

import { snapshotVersion } from '../admin/rcp';
import { createApp } from '../app';
import { openDb } from '../db';
import { createCreatorRequest, resolveCreatorRequest } from '../discover';
import type { Extraction } from '../import/extract';
import type { ImportDeps } from '../import/pipeline';

const RECIPE: Extraction = {
  status: 'recipe',
  creditedTo: null,
  title: 'Salmon Bowl',
  servings: 2,
  totalMinutes: 25,
  ingredients: [{ name: 'Salmon fillets', englishName: 'Salmon fillets', quantity: 2, unit: '', estimated: false }],
  steps: [{ text: 'Cook it.', timerSeconds: null, timerLabel: null }],
  nutritionPerServing: { kcal: 540, protein: 38, carbs: 52, fat: 19, fiber: null, sodium: null },
};
const URL_ = 'https://www.tiktok.com/@maya/video/7341';

function setup() {
  const db = openDb(':memory:');
  const extract = vi.fn(async () => RECIPE);
  const importDeps: ImportDeps = {
    fetchPage: async () => '',
    getPostInfo: async () => ({
      caption: 'RECIPE',
      title: null,
      author: '@maya',
      thumbnailUrl: null,
      durationSeconds: 30,
    }),
    readVideo: async () => ({ transcript: '', frames: [] }),
    extract,
  };
  const app = createApp({ db, importDeps, fetchCover: async () => null });
  const post = async (path: string, body: unknown, device = 'device-events000000001') =>
    (await (
      await app.request(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-ds-device': device },
        body: JSON.stringify(body),
      })
    ).json()) as Record<string, unknown>;
  return { db, app, post, extract };
}

describe('shared recipes followed by phones', () => {
  it('tells the phone which shared recipe its copy is, and hands out newer versions', async () => {
    const { db, post } = setup();
    const first = (await post('/import', { url: URL_ })) as { shared: { rcpId: string; version: number } };
    expect(first.shared).toEqual({ rcpId: expect.stringMatching(/^rcp_[0-9a-f]{8}$/), version: 1 });
    const again = (await post('/import', { url: URL_ })) as { via: string; shared: unknown };
    expect(again).toMatchObject({ via: 'known', shared: first.shared });

    const have = [{ rcpId: first.shared.rcpId, version: 1 }];
    expect(await post('/v1/recipes/updates', { have })).toEqual({ ok: true, updates: [] });

    // A credit fix in the admin: a new version reaches the phone.
    const { id } = db.prepare('SELECT id FROM discover_recipes').get() as { id: string };
    snapshotVersion(db, id, 'credit', null);
    db.prepare(`UPDATE discover_recipes SET credit_name = '@maya.cooks' WHERE id = ?`).run(id);
    const res = (await post('/v1/recipes/updates', { have })) as { updates: Record<string, unknown>[] };
    expect(res.updates).toEqual([
      expect.objectContaining({ rcpId: first.shared.rcpId, version: 2, author: '@maya.cooks', title: 'Salmon Bowl' }),
    ]);
  });

  it('points a merged recipe at the one it now lives in', async () => {
    const { db, post } = setup();
    const a = (await post('/import', { url: URL_ })) as { shared: { rcpId: string } };
    const b = (await post('/import', { url: 'https://www.tiktok.com/@maya/video/9999' })) as {
      shared: { rcpId: string };
    };
    db.prepare(
      `UPDATE discover_recipes SET merged_into = (SELECT id FROM discover_recipes WHERE rcp_id = ?), status = 'hidden' WHERE rcp_id = ?`,
    ).run(b.shared.rcpId, a.shared.rcpId);
    const res = (await post('/v1/recipes/updates', { have: [{ rcpId: a.shared.rcpId, version: 1 }] })) as {
      updates: Record<string, unknown>[];
    };
    expect(res.updates).toEqual([expect.objectContaining({ rcpId: a.shared.rcpId, movedTo: b.shared.rcpId })]);
  });

  it('refuses to save a recipe its creator had taken down, by any link, without reading it', async () => {
    const { db, post, extract } = setup();
    await post('/import', { url: URL_ });
    db.prepare(`UPDATE discover_recipes SET status = 'removed'`).run();
    expect(await post('/import', { url: `${URL_}?is_from_webapp=1` })).toMatchObject({ ok: false, error: 'removed' });
    expect(extract).toHaveBeenCalledTimes(1);
  });

  it('tells copies that the creator had the recipe taken down, with nothing of it left', async () => {
    const { db, post } = setup();
    const res = (await post('/import', { url: URL_ })) as { shared: { rcpId: string; version: number } };
    const { id } = db.prepare(`SELECT id FROM discover_recipes`).get() as { id: string };
    db.prepare(`UPDATE discover_recipes SET status = 'live'`).run();
    const req = createCreatorRequest(db, {
      recipeId: id,
      action: 'remove',
      creditTo: null,
      email: 'maya@example.com',
    })!;
    expect(resolveCreatorRequest(db, req.id, true)).toBe(true);

    const { updates } = (await post('/v1/recipes/updates', { have: [res.shared] })) as {
      updates: Record<string, unknown>[];
    };
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({
      status: 'removed',
      title: 'Salmon Bowl',
      ingredients: [],
      steps: [],
      nutrition: null,
      sourceUrl: URL_,
    });
    expect(updates[0].version).toBeGreaterThan(res.shared.version);
  });
});

describe('app events', () => {
  it('keeps known events with the recipe they are about, and refuses unknown ones', async () => {
    const { db, post } = setup();
    const { shared } = (await post('/import', { url: URL_ })) as { shared: { rcpId: string } };
    expect(
      await post('/v1/events', {
        events: [
          { name: 'meal_planned', rcpId: shared.rcpId },
          { name: 'discover_collection_view', collectionId: 'edit-12' },
        ],
      }),
    ).toEqual({ ok: true });
    const rows = db.prepare('SELECT name, recipe_id, collection_id, subject FROM app_events ORDER BY id').all();
    const { id } = db.prepare('SELECT id FROM discover_recipes').get() as { id: string };
    expect(rows).toEqual([
      { name: 'meal_planned', recipe_id: id, collection_id: null, subject: 'device:device-events000000001' },
      {
        name: 'discover_collection_view',
        recipe_id: null,
        collection_id: 'edit-12',
        subject: 'device:device-events000000001',
      },
    ]);
    expect(await post('/v1/events', { events: [{ name: 'hack_the_planet' }] })).toMatchObject({ ok: false });
  });
});
