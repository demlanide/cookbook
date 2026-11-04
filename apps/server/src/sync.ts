import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import type { Db } from './db';

export const SYNC_KINDS = [
  'settings',
  'recipes',
  'collections',
  'recipe_collections',
  'cook_log',
  'meal_entries',
  'grocery_sources',
  'grocery_items',
  'grocery_marks',
] as const;

export const SyncRecord = z.object({
  kind: z.enum(SYNC_KINDS),
  id: z.string().min(1).max(200),
  /** The row as the phone stores it; null when deleted. */
  data: z.record(z.string(), z.unknown()).nullable(),
  deleted: z.boolean(),
  updatedAt: z.string().max(40),
});
export type SyncRecord = z.infer<typeof SyncRecord>;

export const SyncBody = z.object({
  since: z.number().int().min(0),
  changes: z.array(SyncRecord).max(500),
});

const PULL_LIMIT = 1000;

/**
 * Applies the phone's changes (the later edit wins) and returns everything newer than `since`.
 * Pulls come in pages; `more` says to call again with the returned version.
 */
export function sync(db: Db, userId: string, since: number, changes: SyncRecord[]) {
  const existing = db.prepare('SELECT updated_at FROM sync_records WHERE user_id = ? AND kind = ? AND id = ?');
  const bump = db.prepare('UPDATE sync_counter SET n = n + 1 RETURNING n');
  const upsert = db.prepare(
    `INSERT INTO sync_records (user_id, kind, id, data, deleted, updated_at, version) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, kind, id) DO UPDATE SET data = excluded.data, deleted = excluded.deleted,
       updated_at = excluded.updated_at, version = excluded.version`,
  );
  let accepted = 0;
  db.transaction(() => {
    for (const c of changes) {
      const prev = existing.get(userId, c.kind, c.id) as { updated_at: string } | undefined;
      if (prev && prev.updated_at > c.updatedAt) continue;
      const { n } = bump.get() as { n: number };
      upsert.run(userId, c.kind, c.id, c.data ? JSON.stringify(c.data) : null, c.deleted ? 1 : 0, c.updatedAt, n);
      accepted++;
    }
  })();

  const rows = db
    .prepare(
      `SELECT kind, id, data, deleted, updated_at, version FROM sync_records
       WHERE user_id = ? AND version > ? ORDER BY version LIMIT ?`,
    )
    .all(userId, since, PULL_LIMIT + 1) as {
    kind: SyncRecord['kind'];
    id: string;
    data: string | null;
    deleted: number;
    updated_at: string;
    version: number;
  }[];
  const page = rows.slice(0, PULL_LIMIT);
  return {
    accepted,
    more: rows.length > PULL_LIMIT,
    version: page.length ? page[page.length - 1].version : since,
    changes: page.map((r) => ({
      kind: r.kind,
      id: r.id,
      data: r.data ? (JSON.parse(r.data) as Record<string, unknown>) : null,
      deleted: r.deleted === 1,
      updatedAt: r.updated_at,
    })),
  };
}

/** Recipe photos: data/files/<user id>/<name>.jpg */
export const FILE_NAME = /^[A-Za-z0-9_-]{1,100}\.jpg$/;

export function userFileDir(dataDir: string, userId: string) {
  const dir = path.join(dataDir, 'files', userId);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function deleteUserFiles(dataDir: string, userId: string) {
  rmSync(path.join(dataDir, 'files', userId), { recursive: true, force: true });
}
