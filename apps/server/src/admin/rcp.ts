import { randomBytes } from 'node:crypto';

import { nowIso, type Db } from '../db';

/** Public, permanent id of a shared recipe: "rcp_" + 8 hex, used in dinnershelf.com/r/rcp_…. */
export function newRcpId(db: Db): string {
  for (;;) {
    const id = `rcp_${randomBytes(4).toString('hex')}`;
    if (!db.prepare('SELECT 1 FROM discover_recipes WHERE rcp_id = ?').get(id)) return id;
  }
}

/** Gives every shared recipe without one an rcp_id. Cheap; runs at startup and after each recorded import. */
export function backfillRcpIds(db: Db) {
  const rows = db.prepare('SELECT id FROM discover_recipes WHERE rcp_id IS NULL').all() as { id: string }[];
  const set = db.prepare('UPDATE discover_recipes SET rcp_id = ? WHERE id = ?');
  for (const r of rows) set.run(newRcpId(db), r.id);
}

/** Fields a version keeps. */
const VERSIONED = [
  'title',
  'servings',
  'total_minutes',
  'ingredients',
  'steps',
  'nutrition',
  'author',
  'credit_name',
  'credit_url',
  'image_url',
] as const;

/**
 * Keeps the current content of a shared recipe as a version and bumps its version number. Call it
 * right before changing the recipe (re-parse, hand edit, credit fix). Returns the new version.
 * Phones holding a copy pick up versions newer than theirs (see /v1/recipes/updates).
 */
export function snapshotVersion(db: Db, recipeId: string, reason: string, adminId: string | null): number {
  const row = db.prepare(`SELECT version, ${VERSIONED.join(', ')} FROM discover_recipes WHERE id = ?`).get(recipeId) as
    (Record<(typeof VERSIONED)[number], unknown> & { version: number }) | undefined;
  if (!row) throw new Error(`No recipe ${recipeId}`);
  const data = Object.fromEntries(VERSIONED.map((k) => [k, row[k]]));
  db.prepare(
    'INSERT OR REPLACE INTO recipe_versions (recipe_id, version, data, by_admin, reason, at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(recipeId, row.version, JSON.stringify(data), adminId, reason, nowIso());
  db.prepare('UPDATE discover_recipes SET version = version + 1, updated_at = ? WHERE id = ?').run(nowIso(), recipeId);
  return row.version + 1;
}
