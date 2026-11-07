import { randomUUID } from 'node:crypto';

import Database from 'better-sqlite3';
import type { SQLiteDatabase } from 'expo-sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Recipe } from '@dinnershelf/shared';

vi.mock('expo-crypto', () => ({ randomUUID }));
vi.mock('@/lib/images', () => ({ resolveImageUri: (u: string | null) => u }));

const { migrate } = await import('./migrate');
const { insertRecipe, getRecipe, deleteRecipe } = await import('./repo');
const { addMeal, listMeals, removeMeal, groceriesFromMeal } = await import('./meals');

/** The slice of expo-sqlite's async API the app uses, over better-sqlite3. */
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

let db: SQLiteDatabase;
let recipe: Recipe;

beforeEach(async () => {
  db = phone();
  await migrate(db);
  const id = await insertRecipe(db, {
    title: 'Chicken & Rice',
    source: { platform: 'manual', url: null, author: null },
    totalMinutes: 40,
    servings: 4,
    ingredients: [
      { name: 'Chicken thighs', quantity: 600, unit: 'g' },
      { name: 'Rice', quantity: 2, unit: 'cup' },
    ],
    steps: [{ text: 'Cook.', timerSeconds: null, timerLabel: null }],
    nutrition: { kcal: 520, protein: 40, carbs: 50, fat: 15, fiber: null, sodium: null },
  });
  recipe = (await getRecipe(db, id))!;
});

describe('cooking once, eating it again', () => {
  it('plans the leftovers as their own meals, with groceries bought once', async () => {
    const cookId = await addMeal(db, {
      day: '2026-11-09',
      slot: 'dinner',
      recipe,
      servings: 6,
      groceries: true,
      later: [
        { day: '2026-11-10', slot: 'lunch' },
        { day: '2026-11-11', slot: 'lunch' },
      ],
      portions: 2,
    });
    const meals = await listMeals(db, '2026-11-09', '2026-11-15');
    expect(meals.map((m) => [m.day, m.slot, m.servings, m.cookId === cookId, m.cookDay, m.laterMeals])).toEqual([
      ['2026-11-09', 'dinner', 6, false, null, 2],
      ['2026-11-10', 'lunch', 2, true, '2026-11-09', 0],
      ['2026-11-11', 'lunch', 2, true, '2026-11-09', 0],
    ]);
    // Each meal logs one portion's calories, the cook's own.
    expect(meals.every((m) => m.kcal === 520)).toBe(true);
    expect(await groceriesFromMeal(db, cookId)).toBe(2);
    expect(await groceriesFromMeal(db, meals[1].id)).toBe(0);
  });

  it('removing the cooking takes its leftovers along', async () => {
    const cookId = await addMeal(db, {
      day: '2026-11-09',
      slot: 'dinner',
      recipe,
      servings: 4,
      groceries: true,
      later: [{ day: '2026-11-10', slot: 'lunch' }],
      portions: 2,
    });
    await removeMeal(db, cookId, { keepGroceries: true });
    expect(await listMeals(db, '2026-11-09', '2026-11-15')).toEqual([]);
    const sources = await db.getAllAsync<{ meal_entry_id: string | null }>('SELECT meal_entry_id FROM grocery_sources');
    expect(sources).toEqual([{ meal_entry_id: null }]);
  });
});

describe('deleting a recipe', () => {
  it('leaves its planned meals and groceries alone', async () => {
    await addMeal(db, { day: '2026-11-09', slot: 'dinner', recipe, servings: 2, groceries: true });
    await deleteRecipe(db, recipe.id);
    const [meal] = await listMeals(db, '2026-11-09', '2026-11-09');
    expect(meal).toMatchObject({ title: 'Chicken & Rice', recipeId: null, kcal: 520 });
    expect(await groceriesFromMeal(db, meal.id)).toBe(2);
  });
});
