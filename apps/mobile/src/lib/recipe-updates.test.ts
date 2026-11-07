import { randomUUID } from 'node:crypto';

import Database from 'better-sqlite3';
import type { SQLiteDatabase } from 'expo-sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SharedRecipeUpdate } from '@dinnershelf/shared';

vi.mock('expo-crypto', () => ({ randomUUID }));
vi.mock('@/lib/images', () => ({ resolveImageUri: (u: string | null) => u, deleteCoverImage: vi.fn() }));
vi.mock('./api', () => ({ request: vi.fn() }));
vi.mock('./session', () => ({ getToken: async () => null }));

const { migrate } = await import('@/db/migrate');
const { insertRecipe, getRecipe, updateRecipe } = await import('@/db/repo');
const { applyUpdate } = await import('./recipe-updates');

function phone(): SQLiteDatabase {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  const args = (params: unknown[]) => (params.length === 1 && Array.isArray(params[0]) ? params[0] : params);
  return {
    getFirstAsync: async (sql: string, ...p: unknown[]) => raw.prepare(sql).get(...args(p)) ?? null,
    getAllAsync: async (sql: string, ...p: unknown[]) => raw.prepare(sql).all(...args(p)),
    runAsync: async (sql: string, ...p: unknown[]) => {
      const r = raw.prepare(sql).run(...args(p));
      return { changes: r.changes, lastInsertRowId: Number(r.lastInsertRowid) };
    },
    execAsync: async (sql: string) => {
      if (!/^\s*PRAGMA journal_mode/i.test(sql)) raw.exec(sql);
    },
    withTransactionAsync: async (fn: () => Promise<void>) => {
      raw.exec('BEGIN');
      try {
        await fn();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  } as unknown as SQLiteDatabase;
}

const draft = {
  title: 'Salmon Bowl',
  source: { platform: 'tiktok' as const, url: 'https://www.tiktok.com/@maya/video/1', author: '@maya' },
  totalMinutes: 25,
  servings: 2,
  ingredients: [{ name: 'Salmon', quantity: 2, unit: '' }],
  steps: [{ text: 'Cook it.', timerSeconds: null, timerLabel: null }],
  nutrition: null,
};

const update = (over: Partial<SharedRecipeUpdate> = {}): SharedRecipeUpdate => ({
  rcpId: 'rcp_0000abcd',
  version: 2,
  status: 'live',
  title: 'Gochujang Salmon Bowl',
  servings: 2,
  totalMinutes: 30,
  ingredients: [
    { name: 'Salmon fillets', quantity: 2, unit: '' },
    { name: 'Gochujang', quantity: 2, unit: 'tbsp' },
  ],
  steps: [{ text: 'Glaze and bake.', timerSeconds: 900, timerLabel: 'Oven' }],
  nutrition: null,
  author: '@maya.cooks',
  sourceUrl: draft.source.url,
  ...over,
});

let db: SQLiteDatabase;
beforeEach(async () => {
  db = phone();
  await migrate(db);
});

const row = async (id: string) =>
  (await db.getFirstAsync<{ rcp_id: string; rcp_version: number; edited: string | null }>(
    'SELECT rcp_id, rcp_version, edited FROM recipes WHERE id = ?',
    id,
  ))!;

describe('copies of shared recipes', () => {
  it('take a newer version, except for what the cook changed', async () => {
    const id = await insertRecipe(db, draft, { shared: { rcpId: 'rcp_0000abcd', version: 1 } });
    // The cook renamed it; that stays theirs.
    await updateRecipe(db, id, { ...draft, title: 'My salmon' });
    expect(JSON.parse((await row(id)).edited!)).toEqual(['title']);

    await applyUpdate(db, { id, ...(await row(id)) }, update());
    const r = (await getRecipe(db, id))!;
    expect(r.title).toBe('My salmon');
    expect(r.ingredients.map((i) => i.name)).toEqual(['Salmon fillets', 'Gochujang']);
    expect(r.totalMinutes).toBe(30);
    // Authorship always follows the shared recipe.
    expect(r.source.author).toBe('@maya.cooks');
    expect((await row(id)).rcp_version).toBe(2);
  });

  it('follow a merged recipe to its new id', async () => {
    const id = await insertRecipe(db, draft, { shared: { rcpId: 'rcp_0000abcd', version: 1 } });
    await applyUpdate(db, { id, ...(await row(id)) }, update({ movedTo: 'rcp_1111ffff', version: 5 }));
    expect(await row(id)).toMatchObject({ rcp_id: 'rcp_1111ffff', rcp_version: 5 });
    expect((await getRecipe(db, id))!.rcpId).toBe('rcp_1111ffff');
  });

  it('turn into a note when the creator had the recipe taken down', async () => {
    const id = await insertRecipe(db, draft, { shared: { rcpId: 'rcp_0000abcd', version: 1 } });
    await updateRecipe(db, id, { ...draft, title: 'My salmon' });
    await applyUpdate(
      db,
      { id, ...(await row(id)) },
      update({ status: 'removed', ingredients: [], steps: [], nutrition: null, totalMinutes: null }),
    );
    const r = (await getRecipe(db, id))!;
    expect(r.removedAt).toBeTruthy();
    expect(r.ingredients).toEqual([]);
    expect(r.steps).toEqual([]);
    expect(r.imageUri).toBeNull();
    // What's left: the cook's title, the credit and the link.
    expect(r.title).toBe('My salmon');
    expect(r.source.url).toBe(draft.source.url);
    expect(r.source.author).toBe('@maya.cooks');
  });
});
