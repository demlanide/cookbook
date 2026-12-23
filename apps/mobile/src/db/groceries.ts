import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  aisleFor,
  buildGroceryList,
  groceryKey,
  type Aisle,
  type GrocerySource,
  type Ingredient,
  type Recipe,
} from '@dinnershelf/shared';

const now = () => new Date().toISOString();

export async function addRecipeToGroceries(
  db: SQLiteDatabase,
  recipe: Recipe,
  servings: number,
  mealEntryId: string | null = null,
) {
  await db.runAsync(
    `INSERT INTO grocery_sources (id, recipe_id, meal_entry_id, title, ingredients, base_servings, servings, added_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    randomUUID(),
    recipe.id,
    mealEntryId,
    recipe.title,
    JSON.stringify(recipe.ingredients),
    recipe.servings,
    servings,
    now(),
  );
}

export type ListItem = {
  /** Merge key for recipe items, the row id for typed ones. */
  id: string;
  name: string;
  aisle: Aisle;
  qty: string;
  from: string;
  checked: boolean;
  manual: boolean;
};

export type GroceryList = {
  items: ListItem[];
  /** Recipes on the list, and how many of them came from planned meals. */
  recipeCount: number;
  mealCount: number;
};

export async function getGroceryList(db: SQLiteDatabase, staples: string[]): Promise<GroceryList> {
  const [sources, manual, marks] = await Promise.all([
    db.getAllAsync<{
      id: string;
      title: string;
      ingredients: string;
      base_servings: number;
      servings: number;
      added_at: string;
      meal_entry_id: string | null;
    }>('SELECT * FROM grocery_sources ORDER BY added_at'),
    db.getAllAsync<{ id: string; name: string; checked: number }>('SELECT * FROM grocery_items ORDER BY added_at'),
    db.getAllAsync<{ key: string; state: 'checked' | 'removed'; marked_at: string }>(
      'SELECT * FROM grocery_marks ORDER BY marked_at',
    ),
  ]);
  // Marks made when "garlic clove" and "garlic" were two items still count for the one they are now.
  const markOf = new Map(marks.map((m) => [groceryKey(m.key), m]));
  const merged = buildGroceryList(
    sources.map((s): GrocerySource => ({
      id: s.id,
      title: s.title,
      ingredients: JSON.parse(s.ingredients) as Ingredient[],
      baseServings: s.base_servings,
      servings: s.servings,
      addedAt: s.added_at,
    })),
    staples,
  );
  const items: ListItem[] = [];
  for (const it of merged) {
    const mark = markOf.get(it.key);
    // A tick or removal only covers what was on the list then; a newer recipe brings the item back.
    const state = mark && mark.marked_at >= it.latestAt ? mark.state : null;
    if (state === 'removed') continue;
    items.push({
      id: it.key,
      name: it.name,
      aisle: it.aisle,
      qty: it.qty,
      from: it.from.join(', '),
      checked: state === 'checked',
      manual: false,
    });
  }
  for (const m of manual) {
    items.push({
      id: m.id,
      name: m.name,
      aisle: aisleFor(m.name),
      qty: '',
      from: '',
      checked: m.checked === 1,
      manual: true,
    });
  }
  return {
    items,
    recipeCount: sources.length,
    mealCount: sources.filter((s) => s.meal_entry_id !== null).length,
  };
}

export async function setItemChecked(db: SQLiteDatabase, item: ListItem, checked: boolean) {
  if (item.manual) {
    await db.runAsync('UPDATE grocery_items SET checked = ? WHERE id = ?', checked ? 1 : 0, item.id);
  } else if (checked) {
    await mark(db, item.id, 'checked');
  } else {
    const marks = await db.getAllAsync<{ key: string }>('SELECT key FROM grocery_marks');
    for (const { key } of marks)
      if (groceryKey(key) === item.id) await db.runAsync('DELETE FROM grocery_marks WHERE key = ?', key);
  }
}

export async function removeItem(db: SQLiteDatabase, item: ListItem) {
  if (item.manual) await db.runAsync('DELETE FROM grocery_items WHERE id = ?', item.id);
  else await mark(db, item.id, 'removed');
}

function mark(db: SQLiteDatabase, key: string, state: 'checked' | 'removed') {
  return db.runAsync(
    `INSERT INTO grocery_marks (key, state, marked_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET state = excluded.state, marked_at = excluded.marked_at`,
    key,
    state,
    now(),
  );
}

export async function addManualItem(db: SQLiteDatabase, name: string) {
  await db.runAsync(
    'INSERT INTO grocery_items (id, name, checked, added_at) VALUES (?, ?, 0, ?)',
    randomUUID(),
    name.trim(),
    now(),
  );
}

/** Takes everything already in the cart off the list. */
export async function clearChecked(db: SQLiteDatabase, items: ListItem[]) {
  await db.withTransactionAsync(async () => {
    for (const it of items.filter((i) => i.checked)) await removeItem(db, it);
  });
}

/** Starts a fresh list. Planned meals stay planned. */
export async function clearGroceries(db: SQLiteDatabase) {
  await db.execAsync('DELETE FROM grocery_sources; DELETE FROM grocery_items; DELETE FROM grocery_marks;');
}
