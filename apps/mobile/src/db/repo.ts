import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  toneFor,
  type Collection,
  type Ingredient,
  type Nutrition,
  type Recipe,
  type RecipeDraft,
  type SourcePlatform,
  type Step,
} from '@dinnershelf/shared';

import { resolveImageUri } from '@/lib/images';

type RecipeRow = {
  id: string;
  title: string;
  source_platform: SourcePlatform;
  source_url: string | null;
  source_author: string | null;
  source_recipe_url: string | null;
  total_minutes: number | null;
  servings: number;
  ingredients: string;
  steps: string;
  nutrition: string | null;
  tone: string;
  image_uri: string | null;
  notes: string;
  cooked_count: number;
  last_cooked_at: string | null;
  created_at: string;
  updated_at: string;
  collection_ids: string | null;
  rcp_id: string | null;
  removed_at: string | null;
};

type CollectionRow = { id: string; name: string; tone: string; pinned: number; created_at: string };

export type CollectionWithCount = Collection & { recipeCount: number };

const RECIPE_SELECT = `
  SELECT r.*, (
    SELECT group_concat(rc.collection_id) FROM recipe_collections rc WHERE rc.recipe_id = r.id
  ) AS collection_ids
  FROM recipes r`;

function toRecipe(row: RecipeRow): Recipe {
  return {
    id: row.id,
    title: row.title,
    source: {
      platform: row.source_platform,
      url: row.source_url,
      author: row.source_author,
      ...(row.source_recipe_url ? { recipeUrl: row.source_recipe_url } : {}),
    },
    totalMinutes: row.total_minutes,
    servings: row.servings,
    ingredients: JSON.parse(row.ingredients) as Ingredient[],
    steps: JSON.parse(row.steps) as Step[],
    nutrition: row.nutrition ? (JSON.parse(row.nutrition) as Nutrition) : null,
    tone: row.tone,
    imageUri: resolveImageUri(row.image_uri),
    notes: row.notes,
    cookedCount: row.cooked_count,
    lastCookedAt: row.last_cooked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    collectionIds: row.collection_ids ? row.collection_ids.split(',') : [],
    rcpId: row.rcp_id,
    removedAt: row.removed_at ?? null,
  };
}

function toCollection(row: CollectionRow): Collection {
  return { id: row.id, name: row.name, tone: row.tone, pinned: row.pinned === 1, createdAt: row.created_at };
}

const now = () => new Date().toISOString();

// ---------- Recipes ----------

export async function listRecipes(db: SQLiteDatabase): Promise<Recipe[]> {
  const rows = await db.getAllAsync<RecipeRow>(`${RECIPE_SELECT} ORDER BY r.created_at DESC`);
  return rows.map(toRecipe);
}

export async function countRecipes(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM recipes');
  return row?.n ?? 0;
}

export async function getRecipe(db: SQLiteDatabase, id: string): Promise<Recipe | null> {
  const row = await db.getFirstAsync<RecipeRow>(`${RECIPE_SELECT} WHERE r.id = ?`, id);
  return row ? toRecipe(row) : null;
}

export async function insertRecipe(
  db: SQLiteDatabase,
  draft: RecipeDraft,
  opts: {
    id?: string;
    collectionIds?: string[];
    createdAt?: string;
    cookedCount?: number;
    imageUri?: string | null;
    /** The shared recipe it's a copy of, from the import answer. */
    shared?: { rcpId: string; version: number };
  } = {},
): Promise<string> {
  const id = opts.id ?? randomUUID();
  const at = opts.createdAt ?? now();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO recipes (id, title, source_platform, source_url, source_author, source_recipe_url, total_minutes,
        servings, ingredients, steps, nutrition, tone, image_uri, cooked_count, created_at, updated_at, rcp_id, rcp_version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      draft.title,
      draft.source.platform,
      draft.source.url,
      draft.source.author,
      draft.source.recipeUrl ?? null,
      draft.totalMinutes,
      draft.servings,
      JSON.stringify(draft.ingredients),
      JSON.stringify(draft.steps),
      draft.nutrition ? JSON.stringify(draft.nutrition) : null,
      toneFor(id),
      opts.imageUri ?? null,
      opts.cookedCount ?? 0,
      at,
      at,
      opts.shared?.rcpId ?? null,
      opts.shared?.version ?? null,
    );
    for (const cid of opts.collectionIds ?? []) {
      await db.runAsync(
        'INSERT INTO recipe_collections (recipe_id, collection_id, added_at) VALUES (?, ?, ?)',
        id,
        cid,
        at,
      );
    }
  });
  return id;
}

/** The saved recipe imported from this post or page, if any. URLs are compared after normalization. */
export async function findRecipeBySourceUrl(db: SQLiteDatabase, url: string): Promise<Recipe | null> {
  const row = await db.getFirstAsync<RecipeRow>(
    `${RECIPE_SELECT} WHERE r.source_url = ? ORDER BY r.created_at ASC LIMIT 1`,
    url,
  );
  return row ? toRecipe(row) : null;
}

/** Adds a recipe to more collections without removing it from any. */
export async function addRecipeToCollections(db: SQLiteDatabase, recipeId: string, collectionIds: string[]) {
  const at = now();
  for (const cid of collectionIds) {
    await db.runAsync(
      'INSERT OR IGNORE INTO recipe_collections (recipe_id, collection_id, added_at) VALUES (?, ?, ?)',
      recipeId,
      cid,
      at,
    );
  }
}

/** Content fields a cook can change; an update of the shared recipe leaves the changed ones alone. */
export const EDITABLE = ['title', 'servings', 'total_minutes', 'ingredients', 'steps', 'nutrition'] as const;
export type EditableField = (typeof EDITABLE)[number];

/** Saves edits to a recipe's content. Notes, cooking history and creation date stay. */
export async function updateRecipe(
  db: SQLiteDatabase,
  id: string,
  draft: RecipeDraft,
  opts: { imageUri?: string | null; collectionIds?: string[] } = {},
) {
  await db.withTransactionAsync(async () => {
    // Fields the cook changed stay theirs when the shared recipe this is a copy of is updated.
    const before = await db.getFirstAsync<Record<EditableField, unknown> & { edited: string | null }>(
      `SELECT ${EDITABLE.join(', ')}, edited FROM recipes WHERE id = ?`,
      id,
    );
    const after: Record<EditableField, unknown> = {
      title: draft.title,
      servings: draft.servings,
      total_minutes: draft.totalMinutes,
      ingredients: JSON.stringify(draft.ingredients),
      steps: JSON.stringify(draft.steps),
      nutrition: draft.nutrition ? JSON.stringify(draft.nutrition) : null,
    };
    const edited = new Set<string>(before?.edited ? (JSON.parse(before.edited) as string[]) : []);
    for (const f of EDITABLE) if (before && before[f] !== after[f]) edited.add(f);
    await db.runAsync(
      `UPDATE recipes SET title = ?, source_platform = ?, source_url = ?, source_author = ?, source_recipe_url = ?,
         total_minutes = ?,
         servings = ?, ingredients = ?, steps = ?, nutrition = ?, updated_at = ?, edited = ?${opts.imageUri !== undefined ? ', image_uri = ?' : ''}
       WHERE id = ?`,
      draft.title,
      draft.source.platform,
      draft.source.url,
      draft.source.author,
      draft.source.recipeUrl ?? null,
      draft.totalMinutes,
      draft.servings,
      JSON.stringify(draft.ingredients),
      JSON.stringify(draft.steps),
      draft.nutrition ? JSON.stringify(draft.nutrition) : null,
      now(),
      edited.size ? JSON.stringify([...edited]) : null,
      ...(opts.imageUri !== undefined ? [opts.imageUri] : []),
      id,
    );
  });
  if (opts.collectionIds) await setRecipeCollections(db, id, opts.collectionIds);
}

export async function setRecipeNotes(db: SQLiteDatabase, id: string, notes: string) {
  await db.runAsync('UPDATE recipes SET notes = ?, updated_at = ? WHERE id = ?', notes, now(), id);
}

export async function markCooked(db: SQLiteDatabase, id: string) {
  const at = now();
  await db.runAsync(
    'UPDATE recipes SET cooked_count = cooked_count + 1, last_cooked_at = ?, updated_at = ? WHERE id = ?',
    at,
    at,
    id,
  );
}

/** A finished cook from cook mode: counts as cooked and keeps how it went. */
export async function logCook(
  db: SQLiteDatabase,
  entry: { recipeId: string; minutes: number | null; servings: number; rating: number | null },
) {
  const at = now();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'INSERT INTO cook_log (id, recipe_id, cooked_at, minutes, servings, rating) VALUES (?, ?, ?, ?, ?, ?)',
      randomUUID(),
      entry.recipeId,
      at,
      entry.minutes,
      entry.servings,
      entry.rating,
    );
    await db.runAsync(
      'UPDATE recipes SET cooked_count = cooked_count + 1, last_cooked_at = ?, updated_at = ? WHERE id = ?',
      at,
      at,
      entry.recipeId,
    );
  });
}

/** Sets a recipe's cover, e.g. from the photo taken after cooking. */
export async function setRecipeImage(db: SQLiteDatabase, id: string, imageUri: string) {
  await db.runAsync('UPDATE recipes SET image_uri = ?, updated_at = ? WHERE id = ?', imageUri, now(), id);
}

/** Undo the last "cooked". The previous date is not kept, so last_cooked_at clears at zero. */
export async function unmarkCooked(db: SQLiteDatabase, id: string) {
  await db.runAsync(
    `UPDATE recipes SET cooked_count = max(cooked_count - 1, 0),
       last_cooked_at = CASE WHEN cooked_count <= 1 THEN NULL ELSE last_cooked_at END,
       updated_at = ? WHERE id = ?`,
    now(),
    id,
  );
}

/**
 * Deletes a recipe from the library, nothing else: meals planned or eaten with it stay in Meals
 * (they keep its title and nutrition) and its ingredients stay on the grocery list.
 */
export async function deleteRecipe(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM recipes WHERE id = ?', id);
}

/** Replace the set of collections a recipe belongs to. Keeps added_at for ones it stays in. */
export async function setRecipeCollections(db: SQLiteDatabase, recipeId: string, collectionIds: string[]) {
  const at = now();
  await db.withTransactionAsync(async () => {
    const keep = collectionIds.map(() => '?').join(',');
    await db.runAsync(
      `DELETE FROM recipe_collections WHERE recipe_id = ?${keep ? ` AND collection_id NOT IN (${keep})` : ''}`,
      recipeId,
      ...collectionIds,
    );
    for (const cid of collectionIds) {
      await db.runAsync(
        'INSERT OR IGNORE INTO recipe_collections (recipe_id, collection_id, added_at) VALUES (?, ?, ?)',
        recipeId,
        cid,
        at,
      );
    }
  });
}

// ---------- Collections ----------

export async function listCollections(db: SQLiteDatabase): Promise<CollectionWithCount[]> {
  const rows = await db.getAllAsync<CollectionRow & { n: number }>(
    `SELECT c.*, (SELECT count(*) FROM recipe_collections rc WHERE rc.collection_id = c.id) AS n
     FROM collections c ORDER BY c.pinned DESC, c.created_at ASC`,
  );
  return rows.map((r) => ({ ...toCollection(r), recipeCount: r.n }));
}

export async function createCollection(
  db: SQLiteDatabase,
  name: string,
  opts: { pinned?: boolean; id?: string; tone?: string } = {},
) {
  const id = opts.id ?? randomUUID();
  await db.runAsync(
    'INSERT INTO collections (id, name, tone, pinned, created_at) VALUES (?, ?, ?, ?, ?)',
    id,
    name.trim(),
    opts.tone ?? toneFor(id),
    opts.pinned ? 1 : 0,
    now(),
  );
  return id;
}

export async function renameCollection(db: SQLiteDatabase, id: string, name: string) {
  await db.runAsync('UPDATE collections SET name = ? WHERE id = ?', name.trim(), id);
}

/** Pinned collections come first in the Library row. */
export async function setCollectionPinned(db: SQLiteDatabase, id: string, pinned: boolean) {
  await db.runAsync('UPDATE collections SET pinned = ? WHERE id = ?', pinned ? 1 : 0, id);
}

/** Deletes the collection only; its recipes stay in the Library. */
export async function deleteCollection(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM collections WHERE id = ?', id);
}
