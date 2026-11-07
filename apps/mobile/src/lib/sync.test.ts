import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import type { SQLiteDatabase } from 'expo-sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Two phones with the app's real schema and triggers, syncing through a real server.
 * Only the device edges are faked: keychain, files and the network hop.
 */

const net = vi.hoisted(() => ({
  token: null as string | null,
  app: null as null | { request: (path: string, init: RequestInit) => Promise<Response> | Response },
}));

vi.mock('expo-crypto', () => ({ randomUUID }));
vi.mock('expo/fetch', () => ({ fetch: vi.fn() }));
vi.mock('@/lib/images', () => ({
  resolveImageUri: (u: string | null) => u,
  imageFileName: () => null,
  localImageFile: () => ({ exists: false, uri: '' }),
}));
vi.mock('./session', () => ({
  getToken: async () => net.token,
  forgetSession: async () => {
    net.token = null;
  },
}));
vi.mock('./api', () => ({
  API_URL: 'http://server',
  OfflineError: class extends Error {},
  request: async (method: string, p: string, opts: { body?: unknown; token?: string | null } = {}) => {
    const res = await net.app!.request(p, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    return { status: res.status, json: await res.json() };
  },
}));

// The real server, loaded by a path the app's type check doesn't follow (its admin pages use Hono's JSX).
type ServerDb = { prepare: (sql: string) => { run: (...a: unknown[]) => unknown } };
const serverSrc = '../../../server/src';
const { createApp } = (await import(/* @vite-ignore */ `${serverSrc}/app`)) as {
  createApp: (deps: Record<string, unknown>) => { request: (path: string, init?: RequestInit) => Promise<Response> };
};
const { openDb } = (await import(/* @vite-ignore */ `${serverSrc}/db`)) as { openDb: (file: string) => ServerDb };
const { migrate } = await import('@/db/migrate');
const { insertRecipe, createCollection, getRecipe, listRecipes, updateRecipe, deleteRecipe, addRecipeToCollections } =
  await import('@/db/repo');
const { getSettings, saveSettings } = await import('@/db/settings');
const { queueEverything, syncNow, pendingChanges } = await import('./sync');

/** The slice of expo-sqlite's async API the app uses, over better-sqlite3. */
function phone(): SQLiteDatabase {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  const args = (params: unknown[]) => (params.length === 1 && Array.isArray(params[0]) ? params[0] : params);
  const db = {
    getFirstAsync: async (sql: string, ...p: unknown[]) => raw.prepare(sql).get(...args(p)) ?? null,
    getAllAsync: async (sql: string, ...p: unknown[]) => raw.prepare(sql).all(...args(p)),
    runAsync: async (sql: string, ...p: unknown[]) => {
      const r = raw.prepare(sql).run(...args(p));
      return { changes: r.changes, lastInsertRowId: Number(r.lastInsertRowid) };
    },
    execAsync: async (sql: string) => {
      if (/^\s*PRAGMA journal_mode/i.test(sql)) return;
      raw.exec(sql);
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
  };
  return db as unknown as SQLiteDatabase;
}

const draft = (title: string) => ({
  title,
  source: { platform: 'manual' as const, url: null, author: null },
  totalMinutes: 20,
  servings: 2,
  ingredients: [{ name: 'Rice', quantity: 1, unit: 'cup' }],
  steps: [{ text: 'Cook.', timerSeconds: null, timerLabel: null }],
  nutrition: null,
});

let a: SQLiteDatabase;
let b: SQLiteDatabase;

async function syncAs(db: SQLiteDatabase) {
  net.token = 'tok';
  expect(await syncNow(db)).toBe('done');
}

beforeEach(async () => {
  const server = openDb(':memory:');
  server.prepare(`INSERT INTO users (id, email, created_at) VALUES ('u1', 'cook@x.co', 'x')`).run();
  server
    .prepare(`INSERT INTO sessions VALUES (?, 'u1', 'x', 'x')`)
    .run(createHash('sha256').update('tok').digest('hex'));
  net.app = createApp({
    db: server,
    dataDir: mkdtempSync(path.join(tmpdir(), 'dinnershelf-sync-')),
    sendEmail: async () => {},
  });
  a = phone();
  b = phone();
  await migrate(a);
  await migrate(b);
});

describe('library sync between two phones', () => {
  it('brings recipes, collections and settings across, and edits and deletions after', async () => {
    const id = await insertRecipe(a, draft('Miso soup'), { collectionIds: [await createCollection(a, 'Weeknight')] });
    await saveSettings(a, { kcalGoal: 1800, account: { id: 'u1', email: 'cook@x.co', name: null, hasApple: false } });
    await queueEverything(a);
    await syncAs(a);
    expect(await pendingChanges(a)).toBe(0);

    await queueEverything(b);
    await syncAs(b);
    const onB = await getRecipe(b, id);
    expect(onB?.title).toBe('Miso soup');
    expect(onB?.collectionIds).toHaveLength(1);
    expect((await getSettings(b)).kcalGoal).toBe(1800);
    // The account itself is per phone.
    expect((await getSettings(b)).account).toBeNull();
    // What arrived from the server isn't sent back.
    expect(await pendingChanges(b)).toBe(0);

    await updateRecipe(b, id, draft('Miso soup, extra ginger'));
    await syncAs(b);
    await syncAs(a);
    expect((await getRecipe(a, id))?.title).toBe('Miso soup, extra ginger');

    await deleteRecipe(a, id);
    await syncAs(a);
    await syncAs(b);
    expect(await listRecipes(b)).toEqual([]);
  });

  it('keeps the later of two edits made offline', async () => {
    const id = await insertRecipe(a, draft('Dal'));
    await queueEverything(a);
    await syncAs(a);
    await queueEverything(b);
    await syncAs(b);

    await updateRecipe(a, id, draft('Dal, first edit'));
    await new Promise((r) => setTimeout(r, 5));
    await updateRecipe(b, id, draft('Dal, later edit'));
    await syncAs(b);
    await syncAs(a);
    await syncAs(b);
    expect((await getRecipe(a, id))?.title).toBe('Dal, later edit');
    expect((await getRecipe(b, id))?.title).toBe('Dal, later edit');
  });

  it('notes changes made by upserts and insert-or-ignore, saving the same thing twice', async () => {
    await saveSettings(a, { diets: ['vegetarian'] });
    await saveSettings(a, { diets: ['vegan'] });
    await saveSettings(a, { diets: ['vegan'], allergies: ['sesame'] });
    const id = await insertRecipe(a, draft('Tofu bowl'));
    const col = await createCollection(a, 'Weeknight');
    await addRecipeToCollections(a, id, [col]);
    const outbox = await a.getAllAsync<{ kind: string; id: string }>(
      'SELECT kind, id FROM sync_outbox ORDER BY kind, id',
    );
    expect(outbox).toEqual(
      expect.arrayContaining([
        { kind: 'settings', id: 'diets' },
        { kind: 'settings', id: 'allergies' },
        { kind: 'recipe_collections', id: `${id}|${col}` },
      ]),
    );
  });
});
