import type { SQLiteDatabase } from 'expo-sqlite';

import { DEFAULT_STAPLES, type Allergen, type BodyStats, type Diet, type MacroSplit } from '@ladle/shared';

/** What the cook told us about themselves. Lives on this iPhone until accounts arrive. */
export type Settings = {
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
};

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  diets: [],
  allergies: [],
  tracking: true,
  kcalGoal: 2100,
  macroSplit: 'balanced',
  body: null,
  staples: DEFAULT_STAPLES,
  notifyImports: false,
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
