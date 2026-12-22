import type { SQLiteDatabase } from 'expo-sqlite';

import {
  DEFAULT_STAPLES,
  type Allergen,
  type BodyStats,
  type Diet,
  type MacroSplit,
  type PlanSlot,
  type UnitSystem,
} from '@dinnershelf/shared';

/** The signed-in account, mirrored here so screens update; the session token is in the keychain. */
export type Account = { id: string; email: string | null; name: string | null; hasApple: boolean };

/** What the cook told us about themselves. */
export type Settings = {
  account: Account | null;
  onboarded: boolean;
  diets: Diet[];
  allergies: Allergen[];
  /** Show calories left for the day in Meals. */
  tracking: boolean;
  kcalGoal: number;
  macroSplit: MacroSplit;
  /** Last answers on the goal screen, to start from when recalculating. */
  body: BodyStats | null;
  /** "Always at home": left off grocery lists. */
  staples: string[];
  notifyImports: boolean;
  /** Recipes saved from public links appear in Discover, credited to their creator. Anonymous. */
  shareImports: boolean;
  /** Show amounts and oven temperatures in these units; null keeps them as the recipe wrote them. */
  units: UnitSystem | null;
  /** Count glasses of water, in Meals under each day. */
  trackWater: boolean;
  /** Glasses a day. */
  waterGoal: number;
  /** Glasses drunk, by day key; only recent days are kept. */
  water: Record<string, number>;
  /** People the cook feeds, themselves included: everyone eats a portion, the log counts one. */
  household: number;
  /** Meals "Plan my week" fills, as last chosen on this phone. */
  planSlots: PlanSlot[];
  /** Creators whose recipes Discover leaves out on this phone ("platform:handle", lowercase). */
  hiddenCreators: string[];
  /**
   * When the person agreed to calorie and water tracking keeping health-related data (goal, food
   * and water logs); null until they do. Tracking stays off without it.
   */
  healthConsentAt: string | null;
};

export const DEFAULT_SETTINGS: Settings = {
  account: null,
  onboarded: false,
  diets: [],
  allergies: [],
  tracking: true,
  kcalGoal: 2100,
  macroSplit: 'balanced',
  body: null,
  staples: DEFAULT_STAPLES,
  notifyImports: false,
  shareImports: true,
  units: null,
  trackWater: false,
  waterGoal: 8,
  water: {},
  household: 1,
  planSlots: ['dinner'],
  hiddenCreators: [],
  healthConsentAt: null,
};

export async function getSettings(db: SQLiteDatabase): Promise<Settings> {
  const rows = await db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM settings');
  const stored: Partial<Settings> = {};
  for (const r of rows) {
    try {
      (stored as Record<string, unknown>)[r.key] = JSON.parse(r.value);
    } catch {
      // A value we can't read falls back to the default.
    }
  }
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function saveSettings(db: SQLiteDatabase, patch: Partial<Settings>) {
  await db.withTransactionAsync(async () => {
    for (const [key, value] of Object.entries(patch)) {
      await db.runAsync(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
        key,
        JSON.stringify(value),
      );
    }
  });
}

/** Sets the glasses of water for a day, keeping the last two months. */
export async function setWater(db: SQLiteDatabase, day: string, glasses: number) {
  const { water } = await getSettings(db);
  const cutoff = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
  const next = Object.fromEntries(Object.entries(water).filter(([d]) => d >= cutoff));
  if (glasses > 0) next[day] = Math.min(glasses, 40);
  else delete next[day];
  await saveSettings(db, { water: next });
}

/**
 * Withdraws consent to health-related data (Profile → Health data): calorie and water tracking go
 * off, and the food log, water counts and goal are deleted. Recipes and meal plans stay; planned
 * meals that were marked eaten are simply not eaten any more. Signed in, the deletions sync up.
 */
export async function withdrawHealthData(db: SQLiteDatabase) {
  await db.withTransactionAsync(async () => {
    // Quick adds (no recipe) are only a food log.
    await db.runAsync('DELETE FROM meal_entries WHERE recipe_id IS NULL');
    await db.runAsync('UPDATE meal_entries SET logged_at = NULL WHERE logged_at IS NOT NULL');
  });
  await saveSettings(db, {
    tracking: false,
    trackWater: false,
    water: {},
    body: null,
    kcalGoal: DEFAULT_SETTINGS.kcalGoal,
    healthConsentAt: null,
  });
}
