import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { dayKey, slotForTime, type FoodItem, type MealSlot, type Nutrition, type Recipe } from '@dinnershelf/shared';

import { resolveImageUri } from '@/lib/images';

import { addRecipeToGroceries } from './groceries';

export type MealEntry = {
  id: string;
  day: string;
  slot: MealSlot;
  recipeId: string | null;
  title: string;
  /**
   * Portions. Cooking: all portions made (eaten now and kept for later meals). Leftovers: the
   * portions eaten at this meal. Calories always count one portion, the cook's own.
   */
  servings: number;
  /** Eaten from food cooked at another meal: that meal's id. Null when this meal is cooked. */
  cookId: string | null;
  /** For leftovers: the day it was cooked. */
  cookDay: string | null;
  /** For a cooking: how many later meals are planned from it. */
  laterMeals: number;
  /** One eaten portion. Null when the recipe has no nutrition yet. */
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  logged: boolean;
  /** A quick add's foods; null for recipes and for quick adds saved before foods were kept. */
  items: FoodItem[] | null;
  tone: string | null;
  imageUri: string | null;
};

type Row = {
  id: string;
  day: string;
  slot: MealSlot;
  recipe_id: string | null;
  title: string;
  servings: number;
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  logged_at: string | null;
  cook_id: string | null;
  cook_day: string | null;
  later_meals: number;
  items: string | null;
  r_title: string | null;
  r_nutrition: string | null;
  tone: string | null;
  image_uri: string | null;
};

const now = () => new Date().toISOString();

function toEntry(row: Row): MealEntry {
  const logged = row.logged_at !== null;
  // A planned meal follows its recipe (nutrition estimated later, title fixed); an eaten one keeps its log.
  const live = !logged && row.r_nutrition ? (JSON.parse(row.r_nutrition) as Nutrition) : null;
  return {
    id: row.id,
    day: row.day,
    slot: row.slot,
    recipeId: row.recipe_id,
    title: (!logged && row.r_title) || row.title,
    servings: row.servings,
    cookId: row.cook_id,
    cookDay: row.cook_day,
    laterMeals: row.later_meals,
    kcal: live ? live.kcal : row.kcal,
    protein: live ? live.protein : row.protein,
    carbs: live ? live.carbs : row.carbs,
    fat: live ? live.fat : row.fat,
    logged,
    items: parseItems(row.items),
    tone: row.tone,
    imageUri: resolveImageUri(row.image_uri),
  };
}

function parseItems(json: string | null): FoodItem[] | null {
  if (!json) return null;
  try {
    const items = JSON.parse(json) as FoodItem[];
    return Array.isArray(items) ? items : null;
  } catch {
    return null;
  }
}

/** One meal, or null when it's gone (removed here or on another device). */
export async function getMeal(db: SQLiteDatabase, id: string): Promise<MealEntry | null> {
  const row = await db.getFirstAsync<Row>(
    `SELECT m.*, r.title AS r_title, r.nutrition AS r_nutrition, r.tone, r.image_uri, c.day AS cook_day,
       (SELECT count(*) FROM meal_entries l WHERE l.cook_id = m.id) AS later_meals
     FROM meal_entries m LEFT JOIN recipes r ON r.id = m.recipe_id LEFT JOIN meal_entries c ON c.id = m.cook_id
     WHERE m.id = ?`,
    id,
  );
  return row ? toEntry(row) : null;
}

/** Meals from `from` to `to`, both "YYYY-MM-DD" and inclusive, in the order they were added. */
export async function listMeals(db: SQLiteDatabase, from: string, to: string): Promise<MealEntry[]> {
  const rows = await db.getAllAsync<Row>(
    `SELECT m.*, r.title AS r_title, r.nutrition AS r_nutrition, r.tone, r.image_uri, c.day AS cook_day,
       (SELECT count(*) FROM meal_entries l WHERE l.cook_id = m.id) AS later_meals
     FROM meal_entries m LEFT JOIN recipes r ON r.id = m.recipe_id LEFT JOIN meal_entries c ON c.id = m.cook_id
     WHERE m.day BETWEEN ? AND ? ORDER BY m.created_at`,
    from,
    to,
  );
  return rows.map(toEntry);
}

/**
 * Plans a recipe: cooked on `day`/`slot` with `servings` portions in all, and, for each of
 * `later`, a meal of leftovers eating `portions` of them. Groceries are for the cooking only.
 */
export async function addMeal(
  db: SQLiteDatabase,
  opts: {
    day: string;
    slot: MealSlot;
    recipe: Recipe;
    servings: number;
    groceries: boolean;
    /** Meals eaten from this cooking. */
    later?: { day: string; slot: MealSlot }[];
    /** Portions eaten at each of those meals (the household). */
    portions?: number;
  },
): Promise<string> {
  const id = randomUUID();
  const n = opts.recipe.nutrition;
  const insert = (entryId: string, day: string, slot: MealSlot, servings: number, cookId: string | null) =>
    db.runAsync(
      `INSERT INTO meal_entries (id, day, slot, recipe_id, title, servings, kcal, protein, carbs, fat, cook_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      entryId,
      day,
      slot,
      opts.recipe.id,
      opts.recipe.title,
      servings,
      n?.kcal ?? null,
      n?.protein ?? null,
      n?.carbs ?? null,
      n?.fat ?? null,
      cookId,
      now(),
    );
  await db.withTransactionAsync(async () => {
    await insert(id, opts.day, opts.slot, opts.servings, null);
    for (const l of opts.later ?? []) await insert(randomUUID(), l.day, l.slot, opts.portions ?? 1, id);
  });
  if (opts.groceries) await addRecipeToGroceries(db, opts.recipe, opts.servings, id);
  return id;
}

/** Something eaten that isn't a saved recipe: a coffee, a snack, dinner out. */
export async function quickAdd(
  db: SQLiteDatabase,
  opts: {
    day: string;
    slot: MealSlot;
    title: string;
    kcal: number;
    protein: number | null;
    carbs: number | null;
    fat: number | null;
    /** The foods it was made of, kept so the meal can be opened again. */
    items?: FoodItem[];
  },
) {
  const at = now();
  const id = randomUUID();
  await db.runAsync(
    `INSERT INTO meal_entries (id, day, slot, recipe_id, title, servings, kcal, protein, carbs, fat, items, logged_at, created_at)
     VALUES (?, ?, ?, NULL, ?, 1, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    opts.day,
    opts.slot,
    opts.title,
    opts.kcal,
    opts.protein,
    opts.carbs,
    opts.fat,
    opts.items?.length ? JSON.stringify(opts.items) : null,
    at,
    at,
  );
  return id;
}

/** Changes a quick add opened again: its meal, name, foods and totals. */
export async function updateQuickAdd(
  db: SQLiteDatabase,
  id: string,
  opts: {
    slot: MealSlot;
    title: string;
    kcal: number;
    protein: number | null;
    carbs: number | null;
    fat: number | null;
    items: FoodItem[];
  },
) {
  await db.runAsync(
    `UPDATE meal_entries SET slot = ?, title = ?, kcal = ?, protein = ?, carbs = ?, fat = ?, items = ?
     WHERE id = ? AND recipe_id IS NULL`,
    opts.slot,
    opts.title,
    opts.kcal,
    opts.protein,
    opts.carbs,
    opts.fat,
    JSON.stringify(opts.items),
    id,
  );
}

/** Recent quick adds, newest first, one per name. */
export type RecentQuickAdd = {
  title: string;
  kcal: number;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
};

export async function recentQuickAdds(db: SQLiteDatabase): Promise<RecentQuickAdd[]> {
  return db.getAllAsync<RecentQuickAdd>(
    `SELECT title, kcal, protein, carbs, fat FROM meal_entries m
     WHERE recipe_id IS NULL AND kcal IS NOT NULL AND created_at = (
       SELECT max(created_at) FROM meal_entries WHERE recipe_id IS NULL AND title = m.title
     )
     ORDER BY created_at DESC LIMIT 8`,
  );
}

/** Marks a meal eaten or not. Eating copies the recipe's current nutrition into the log. */
export async function setMealLogged(db: SQLiteDatabase, entry: MealEntry, logged: boolean) {
  await db.runAsync(
    `UPDATE meal_entries SET logged_at = ?, title = ?, kcal = ?, protein = ?, carbs = ?, fat = ? WHERE id = ?`,
    logged ? now() : null,
    entry.title,
    entry.kcal,
    entry.protein,
    entry.carbs,
    entry.fat,
    entry.id,
  );
}

/** How many ingredients this meal put on the grocery list; 0 when none. */
export async function groceriesFromMeal(db: SQLiteDatabase, mealId: string): Promise<number> {
  const rows = await db.getAllAsync<{ ingredients: string }>(
    'SELECT ingredients FROM grocery_sources WHERE meal_entry_id = ?',
    mealId,
  );
  return rows.reduce((n, r) => n + (JSON.parse(r.ingredients) as unknown[]).length, 0);
}

/**
 * Takes a meal off the plan. Its ingredients leave the grocery list too, unless
 * `keepGroceries`: then they stay, as if added by hand.
 */
export async function removeMeal(db: SQLiteDatabase, id: string, opts: { keepGroceries?: boolean } = {}) {
  await db.withTransactionAsync(async () => {
    // Leftovers of a cooking that's no longer planned have nothing to come from.
    await db.runAsync('DELETE FROM meal_entries WHERE cook_id = ?', id);
    await db.runAsync(
      opts.keepGroceries
        ? 'UPDATE grocery_sources SET meal_entry_id = NULL WHERE meal_entry_id = ?'
        : 'DELETE FROM grocery_sources WHERE meal_entry_id = ?',
      id,
    );
    await db.runAsync('DELETE FROM meal_entries WHERE id = ?', id);
  });
}

/** Today's planned, not yet eaten, meal of this recipe, if any. */
export async function plannedToday(db: SQLiteDatabase, recipeId: string): Promise<MealEntry | null> {
  const rows = await listMeals(db, dayKey(new Date()), dayKey(new Date()));
  return rows.find((m) => m.recipeId === recipeId && !m.logged && !m.cookId) ?? null;
}

/** After cooking: logs the planned meal, or adds one to today at the current mealtime. */
export async function logCookedMeal(db: SQLiteDatabase, recipe: Recipe, servings: number) {
  const planned = await plannedToday(db, recipe.id);
  if (planned) return setMealLogged(db, planned, true);
  const at = now();
  const n = recipe.nutrition;
  await db.runAsync(
    `INSERT INTO meal_entries (id, day, slot, recipe_id, title, servings, kcal, protein, carbs, fat, logged_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    randomUUID(),
    dayKey(new Date()),
    slotForTime(new Date()),
    recipe.id,
    recipe.title,
    servings,
    n?.kcal ?? null,
    n?.protein ?? null,
    n?.carbs ?? null,
    n?.fat ?? null,
    at,
    at,
  );
}

/** Planned (not eaten) meals of a recipe, for the delete confirmation. */
export async function plannedMealsOf(db: SQLiteDatabase, recipeId: string): Promise<{ day: string; slot: MealSlot }[]> {
  return db.getAllAsync<{ day: string; slot: MealSlot }>(
    'SELECT day, slot FROM meal_entries WHERE recipe_id = ? AND logged_at IS NULL ORDER BY day',
    recipeId,
  );
}
