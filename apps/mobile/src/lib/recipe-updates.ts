import type { SQLiteDatabase } from 'expo-sqlite';

import type { SharedRecipeUpdate } from '@dinnershelf/shared';

import type { EditableField } from '@/db/repo';

import { request } from './api';
import { deleteCoverImage } from './images';
import { getToken } from './session';

type CopyRow = {
  id: string;
  rcp_id: string;
  rcp_version: number | null;
  edited: string | null;
  image_uri?: string | null;
};

/** Columns an update writes, from the shared recipe's fields. */
const COLUMNS: Record<EditableField, (u: SharedRecipeUpdate) => unknown> = {
  title: (u) => u.title,
  servings: (u) => u.servings,
  total_minutes: (u) => u.totalMinutes,
  ingredients: (u) => JSON.stringify(u.ingredients),
  steps: (u) => JSON.stringify(u.steps),
  nutrition: (u) => (u.nutrition ? JSON.stringify(u.nutrition) : null),
};

/**
 * Brings saved copies of shared recipes up to date: a re-parse, an admin's fix or a creator's credit
 * correction reaches every phone that saved it. Fields the cook changed stay theirs; the credit
 * always follows the shared recipe. Returns how many copies changed. Throws when offline.
 */
export async function pullRecipeUpdates(db: SQLiteDatabase): Promise<number> {
  const rows = await db.getAllAsync<CopyRow>(
    'SELECT id, rcp_id, rcp_version, edited, image_uri FROM recipes WHERE rcp_id IS NOT NULL',
  );
  if (rows.length === 0) return 0;
  const have = [...new Map(rows.map((r) => [r.rcp_id, r.rcp_version ?? 0])).entries()].map(([rcpId, version]) => ({
    rcpId,
    version,
  }));
  const { status, json } = await request<{ updates: SharedRecipeUpdate[] }>('POST', '/v1/recipes/updates', {
    body: { have: have.slice(0, 2000) },
    token: await getToken(),
  });
  if (status !== 200 || !json?.updates) return 0;
  let changed = 0;
  for (const u of json.updates) {
    for (const row of rows.filter((r) => r.rcp_id === u.rcpId)) {
      await applyUpdate(db, row, u);
      changed++;
    }
  }
  return changed;
}

/** Writes one update onto one copy. */
export async function applyUpdate(db: SQLiteDatabase, row: CopyRow, u: SharedRecipeUpdate) {
  if (u.status === 'removed') return removeCopy(db, row, u);
  const edited = new Set(row.edited ? (JSON.parse(row.edited) as string[]) : []);
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [col, value] of Object.entries(COLUMNS) as [EditableField, (u: SharedRecipeUpdate) => unknown][]) {
    if (edited.has(col)) continue;
    sets.push(`${col} = ?`);
    values.push(value(u));
  }
  // Authorship isn't the cook's to change: it always follows the shared recipe.
  sets.push('source_author = ?', 'rcp_id = ?', 'rcp_version = ?', 'updated_at = ?');
  values.push(u.author, u.movedTo ?? u.rcpId, u.version, new Date().toISOString());
  await db.runAsync(`UPDATE recipes SET ${sets.join(', ')} WHERE id = ?`, ...(values as string[]), row.id);
}

/**
 * The creator had the recipe taken down: the copy turns into a note. Its ingredients, steps,
 * nutrition and photo go; the title, the credit and the link to the original post stay.
 */
async function removeCopy(db: SQLiteDatabase, row: CopyRow, u: SharedRecipeUpdate) {
  const at = new Date().toISOString();
  await db.runAsync(
    `UPDATE recipes SET ingredients = '[]', steps = '[]', nutrition = NULL, total_minutes = NULL, image_uri = NULL,
       source_author = ?, rcp_id = ?, rcp_version = ?, removed_at = coalesce(removed_at, ?), updated_at = ?
     WHERE id = ?`,
    u.author,
    u.movedTo ?? u.rcpId,
    u.version,
    at,
    at,
    row.id,
  );
  deleteCoverImage(row.image_uri ?? null);
}
