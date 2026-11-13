import { randomUUID } from 'node:crypto';

import Database from 'better-sqlite3';
import type { SQLiteDatabase } from 'expo-sqlite';
import { expect, it, vi } from 'vitest';

vi.mock('expo-crypto', () => ({ randomUUID }));
vi.mock('@/lib/images', () => ({ resolveImageUri: (u: string | null) => u, deleteCoverImage: vi.fn() }));

const { migrate } = await import('@/db/migrate');
const { insertRecipe, getRecipe } = await import('@/db/repo');
const { addMeal, quickAdd, listMeals, setMealLogged } = await import('@/db/meals');
const { getSettings, saveSettings, withdrawHealthData } = await import('@/db/settings');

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

it('withdrawing health data deletes the food log, water and goal, and keeps recipes and plans', async () => {
  const db = phone();
  await migrate(db);
  const recipeId = await insertRecipe(db, {
    title: 'Salmon Bowl',
    source: { platform: 'manual', url: null, author: null },
    totalMinutes: 20,
    servings: 2,
    ingredients: [{ name: 'Salmon', quantity: 1, unit: '' }],
    steps: [{ text: 'Cook it.', timerSeconds: null, timerLabel: null }],
    nutrition: { kcal: 500, protein: 30, carbs: 40, fat: 20, fiber: null, sodium: null },
  });
  const recipe = (await getRecipe(db, recipeId))!;
  await addMeal(db, { day: '2026-11-13', slot: 'dinner', recipe, servings: 1, groceries: false });
  await quickAdd(db, { day: '2026-11-13', slot: 'snack', title: 'Latte', kcal: 150, protein: 8, carbs: 12, fat: 6 });
  const [dinner] = (await listMeals(db, '2026-11-13', '2026-11-13')).filter((m) => m.recipeId);
  await setMealLogged(db, dinner, true);
  await saveSettings(db, {
    tracking: true,
    trackWater: true,
    water: { '2026-11-13': 5 },
    kcalGoal: 1800,
    healthConsentAt: '2026-11-13T10:00:00Z',
  });

  await withdrawHealthData(db);

  const meals = await listMeals(db, '2026-11-13', '2026-11-13');
  expect(meals.map((m) => m.title)).toEqual(['Salmon Bowl']);
  expect(meals[0].logged).toBe(false);
  expect(await getRecipe(db, recipeId)).toBeTruthy();
  expect(await getSettings(db)).toMatchObject({
    tracking: false,
    trackWater: false,
    water: {},
    kcalGoal: 2100,
    healthConsentAt: null,
  });
});
