import type { SQLiteDatabase } from 'expo-sqlite';

import { seedDemoLibrary } from './seed';

/**
 * Ordered schema migrations. Never edit a shipped entry: append a new one.
 * The index + 1 is stored in PRAGMA user_version.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE recipes (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    source_platform TEXT NOT NULL,
    source_url TEXT,
    source_author TEXT,
    total_minutes INTEGER,
    servings INTEGER NOT NULL,
    ingredients TEXT NOT NULL,
    steps TEXT NOT NULL,
    nutrition TEXT,
    tone TEXT NOT NULL,
    image_uri TEXT,
    notes TEXT NOT NULL DEFAULT '',
    cooked_count INTEGER NOT NULL DEFAULT 0,
    last_cooked_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX recipes_created_at ON recipes (created_at DESC);

  CREATE TABLE collections (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    tone TEXT NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE recipe_collections (
    recipe_id TEXT NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
    collection_id TEXT NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
    added_at TEXT NOT NULL,
    PRIMARY KEY (recipe_id, collection_id)
  );
  CREATE INDEX recipe_collections_collection ON recipe_collections (collection_id);
  `,
  `
  CREATE TABLE cook_log (
    id TEXT PRIMARY KEY NOT NULL,
    recipe_id TEXT REFERENCES recipes (id) ON DELETE SET NULL,
    cooked_at TEXT NOT NULL,
    minutes INTEGER,
    servings INTEGER,
    rating INTEGER
  );
  CREATE INDEX cook_log_recipe ON cook_log (recipe_id, cooked_at DESC);
  `,
  `
  CREATE TABLE settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );

  -- A planned or eaten meal. Nutrition is one eaten portion, copied when added so a log
  -- survives the recipe being edited or deleted.
  CREATE TABLE meal_entries (
    id TEXT PRIMARY KEY NOT NULL,
    day TEXT NOT NULL,
    slot TEXT NOT NULL,
    recipe_id TEXT REFERENCES recipes (id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    servings INTEGER NOT NULL DEFAULT 1,
    kcal REAL,
    protein REAL,
    carbs REAL,
    fat REAL,
    logged_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX meal_entries_day ON meal_entries (day, slot);
  CREATE INDEX meal_entries_recipe ON meal_entries (recipe_id);

  -- A recipe's ingredients put on the grocery list, copied so the list keeps them.
  CREATE TABLE grocery_sources (
    id TEXT PRIMARY KEY NOT NULL,
    recipe_id TEXT REFERENCES recipes (id) ON DELETE SET NULL,
    meal_entry_id TEXT REFERENCES meal_entries (id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    ingredients TEXT NOT NULL,
    base_servings INTEGER NOT NULL,
    servings INTEGER NOT NULL,
    added_at TEXT NOT NULL
  );

  -- Items typed into the list by hand.
  CREATE TABLE grocery_items (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    checked INTEGER NOT NULL DEFAULT 0,
    added_at TEXT NOT NULL
  );

  -- Ticked or removed merged items, by merge key. Applies to amounts added before marked_at.
  CREATE TABLE grocery_marks (
    key TEXT PRIMARY KEY NOT NULL,
    state TEXT NOT NULL,
    marked_at TEXT NOT NULL
  );
  `,
];

export async function migrate(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  if (current >= MIGRATIONS.length) return;

  await db.withTransactionAsync(async () => {
    for (let v = current; v < MIGRATIONS.length; v++) {
      await db.execAsync(MIGRATIONS[v]);
    }
    await db.execAsync(`PRAGMA user_version = ${MIGRATIONS.length}`);
  });

  // Fresh install in development: fill the library so every screen has something to show.
  if (current === 0 && __DEV__) await seedDemoLibrary(db);
}
