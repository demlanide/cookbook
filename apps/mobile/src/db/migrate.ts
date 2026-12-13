import type { SQLiteDatabase } from 'expo-sqlite';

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
  `
  -- Sync with the account's other devices. Triggers note every local change in the outbox;
  -- changes arriving from the server are applied with applying = 1 so they aren't sent back.
  CREATE TABLE sync_outbox (
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    changed_at TEXT NOT NULL,
    PRIMARY KEY (kind, id)
  );
  CREATE TABLE sync_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    applying INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 0,
    last_sync_at TEXT
  );
  INSERT INTO sync_state (id) VALUES (1);
  -- Photos already uploaded.
  CREATE TABLE sync_files (name TEXT PRIMARY KEY NOT NULL);
  CREATE TRIGGER recipes_sync_insert AFTER INSERT ON recipes WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('recipes', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER recipes_sync_update AFTER UPDATE ON recipes WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('recipes', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER recipes_sync_delete AFTER DELETE ON recipes WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('recipes', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER collections_sync_insert AFTER INSERT ON collections WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('collections', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER collections_sync_update AFTER UPDATE ON collections WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('collections', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER collections_sync_delete AFTER DELETE ON collections WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('collections', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER recipe_collections_sync_insert AFTER INSERT ON recipe_collections WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('recipe_collections', NEW.recipe_id || '|' || NEW.collection_id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER recipe_collections_sync_update AFTER UPDATE ON recipe_collections WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('recipe_collections', NEW.recipe_id || '|' || NEW.collection_id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER recipe_collections_sync_delete AFTER DELETE ON recipe_collections WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('recipe_collections', OLD.recipe_id || '|' || OLD.collection_id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER cook_log_sync_insert AFTER INSERT ON cook_log WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('cook_log', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER cook_log_sync_update AFTER UPDATE ON cook_log WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('cook_log', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER cook_log_sync_delete AFTER DELETE ON cook_log WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('cook_log', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER meal_entries_sync_insert AFTER INSERT ON meal_entries WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('meal_entries', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER meal_entries_sync_update AFTER UPDATE ON meal_entries WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('meal_entries', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER meal_entries_sync_delete AFTER DELETE ON meal_entries WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('meal_entries', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER grocery_sources_sync_insert AFTER INSERT ON grocery_sources WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('grocery_sources', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER grocery_sources_sync_update AFTER UPDATE ON grocery_sources WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('grocery_sources', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER grocery_sources_sync_delete AFTER DELETE ON grocery_sources WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('grocery_sources', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER grocery_items_sync_insert AFTER INSERT ON grocery_items WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('grocery_items', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER grocery_items_sync_update AFTER UPDATE ON grocery_items WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('grocery_items', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER grocery_items_sync_delete AFTER DELETE ON grocery_items WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('grocery_items', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER grocery_marks_sync_insert AFTER INSERT ON grocery_marks WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('grocery_marks', NEW.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER grocery_marks_sync_update AFTER UPDATE ON grocery_marks WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('grocery_marks', NEW.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER grocery_marks_sync_delete AFTER DELETE ON grocery_marks WHEN (SELECT applying FROM sync_state) = 0
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('grocery_marks', OLD.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER settings_sync_insert AFTER INSERT ON settings WHEN (SELECT applying FROM sync_state) = 0 AND NEW.key IN ('diets', 'allergies', 'tracking', 'kcalGoal', 'macroSplit', 'body', 'staples', 'shareImports')
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('settings', NEW.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER settings_sync_update AFTER UPDATE ON settings WHEN (SELECT applying FROM sync_state) = 0 AND NEW.key IN ('diets', 'allergies', 'tracking', 'kcalGoal', 'macroSplit', 'body', 'staples', 'shareImports')
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('settings', NEW.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  CREATE TRIGGER settings_sync_delete AFTER DELETE ON settings WHEN (SELECT applying FROM sync_state) = 0 AND OLD.key IN ('diets', 'allergies', 'tracking', 'kcalGoal', 'macroSplit', 'body', 'staples', 'shareImports')
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('settings', OLD.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  `,
  `
  -- Links that hit the free import limit, kept so nothing is lost.
  CREATE TABLE import_queue (
    url TEXT PRIMARY KEY NOT NULL,
    added_at TEXT NOT NULL
  );
  `,
  `
  -- Units preference syncs too.
  DROP TRIGGER settings_sync_insert;
  CREATE TRIGGER settings_sync_insert AFTER INSERT ON settings
  WHEN (SELECT applying FROM sync_state) = 0 AND NEW.key IN ('diets', 'allergies', 'tracking', 'kcalGoal', 'macroSplit', 'body', 'staples', 'shareImports', 'units')
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('settings', NEW.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  DROP TRIGGER settings_sync_update;
  CREATE TRIGGER settings_sync_update AFTER UPDATE ON settings
  WHEN (SELECT applying FROM sync_state) = 0 AND NEW.key IN ('diets', 'allergies', 'tracking', 'kcalGoal', 'macroSplit', 'body', 'staples', 'shareImports', 'units')
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('settings', NEW.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  DROP TRIGGER settings_sync_delete;
  CREATE TRIGGER settings_sync_delete AFTER DELETE ON settings
  WHEN (SELECT applying FROM sync_state) = 0 AND OLD.key IN ('diets', 'allergies', 'tracking', 'kcalGoal', 'macroSplit', 'body', 'staples', 'shareImports', 'units')
  BEGIN INSERT OR REPLACE INTO sync_outbox VALUES ('settings', OLD.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END;
  `,
  `
  -- Triggers again, without INSERT OR REPLACE: a trigger takes the conflict rule of the statement
  -- that fired it, so an upsert or INSERT OR IGNORE made the outbox write fail or vanish.
  DROP TRIGGER recipes_sync_insert;
  CREATE TRIGGER recipes_sync_insert AFTER INSERT ON recipes WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'recipes' AND id = NEW.id;
    INSERT INTO sync_outbox VALUES ('recipes', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER recipes_sync_update;
  CREATE TRIGGER recipes_sync_update AFTER UPDATE ON recipes WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'recipes' AND id = NEW.id;
    INSERT INTO sync_outbox VALUES ('recipes', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER recipes_sync_delete;
  CREATE TRIGGER recipes_sync_delete AFTER DELETE ON recipes WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'recipes' AND id = OLD.id;
    INSERT INTO sync_outbox VALUES ('recipes', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER collections_sync_insert;
  CREATE TRIGGER collections_sync_insert AFTER INSERT ON collections WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'collections' AND id = NEW.id;
    INSERT INTO sync_outbox VALUES ('collections', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER collections_sync_update;
  CREATE TRIGGER collections_sync_update AFTER UPDATE ON collections WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'collections' AND id = NEW.id;
    INSERT INTO sync_outbox VALUES ('collections', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER collections_sync_delete;
  CREATE TRIGGER collections_sync_delete AFTER DELETE ON collections WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'collections' AND id = OLD.id;
    INSERT INTO sync_outbox VALUES ('collections', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER recipe_collections_sync_insert;
  CREATE TRIGGER recipe_collections_sync_insert AFTER INSERT ON recipe_collections WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'recipe_collections' AND id = NEW.recipe_id || '|' || NEW.collection_id;
    INSERT INTO sync_outbox VALUES ('recipe_collections', NEW.recipe_id || '|' || NEW.collection_id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER recipe_collections_sync_update;
  CREATE TRIGGER recipe_collections_sync_update AFTER UPDATE ON recipe_collections WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'recipe_collections' AND id = NEW.recipe_id || '|' || NEW.collection_id;
    INSERT INTO sync_outbox VALUES ('recipe_collections', NEW.recipe_id || '|' || NEW.collection_id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER recipe_collections_sync_delete;
  CREATE TRIGGER recipe_collections_sync_delete AFTER DELETE ON recipe_collections WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'recipe_collections' AND id = OLD.recipe_id || '|' || OLD.collection_id;
    INSERT INTO sync_outbox VALUES ('recipe_collections', OLD.recipe_id || '|' || OLD.collection_id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER cook_log_sync_insert;
  CREATE TRIGGER cook_log_sync_insert AFTER INSERT ON cook_log WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'cook_log' AND id = NEW.id;
    INSERT INTO sync_outbox VALUES ('cook_log', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER cook_log_sync_update;
  CREATE TRIGGER cook_log_sync_update AFTER UPDATE ON cook_log WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'cook_log' AND id = NEW.id;
    INSERT INTO sync_outbox VALUES ('cook_log', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER cook_log_sync_delete;
  CREATE TRIGGER cook_log_sync_delete AFTER DELETE ON cook_log WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'cook_log' AND id = OLD.id;
    INSERT INTO sync_outbox VALUES ('cook_log', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER meal_entries_sync_insert;
  CREATE TRIGGER meal_entries_sync_insert AFTER INSERT ON meal_entries WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'meal_entries' AND id = NEW.id;
    INSERT INTO sync_outbox VALUES ('meal_entries', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER meal_entries_sync_update;
  CREATE TRIGGER meal_entries_sync_update AFTER UPDATE ON meal_entries WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'meal_entries' AND id = NEW.id;
    INSERT INTO sync_outbox VALUES ('meal_entries', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER meal_entries_sync_delete;
  CREATE TRIGGER meal_entries_sync_delete AFTER DELETE ON meal_entries WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'meal_entries' AND id = OLD.id;
    INSERT INTO sync_outbox VALUES ('meal_entries', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER grocery_sources_sync_insert;
  CREATE TRIGGER grocery_sources_sync_insert AFTER INSERT ON grocery_sources WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'grocery_sources' AND id = NEW.id;
    INSERT INTO sync_outbox VALUES ('grocery_sources', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER grocery_sources_sync_update;
  CREATE TRIGGER grocery_sources_sync_update AFTER UPDATE ON grocery_sources WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'grocery_sources' AND id = NEW.id;
    INSERT INTO sync_outbox VALUES ('grocery_sources', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER grocery_sources_sync_delete;
  CREATE TRIGGER grocery_sources_sync_delete AFTER DELETE ON grocery_sources WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'grocery_sources' AND id = OLD.id;
    INSERT INTO sync_outbox VALUES ('grocery_sources', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER grocery_items_sync_insert;
  CREATE TRIGGER grocery_items_sync_insert AFTER INSERT ON grocery_items WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'grocery_items' AND id = NEW.id;
    INSERT INTO sync_outbox VALUES ('grocery_items', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER grocery_items_sync_update;
  CREATE TRIGGER grocery_items_sync_update AFTER UPDATE ON grocery_items WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'grocery_items' AND id = NEW.id;
    INSERT INTO sync_outbox VALUES ('grocery_items', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER grocery_items_sync_delete;
  CREATE TRIGGER grocery_items_sync_delete AFTER DELETE ON grocery_items WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'grocery_items' AND id = OLD.id;
    INSERT INTO sync_outbox VALUES ('grocery_items', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER grocery_marks_sync_insert;
  CREATE TRIGGER grocery_marks_sync_insert AFTER INSERT ON grocery_marks WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'grocery_marks' AND id = NEW.key;
    INSERT INTO sync_outbox VALUES ('grocery_marks', NEW.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER grocery_marks_sync_update;
  CREATE TRIGGER grocery_marks_sync_update AFTER UPDATE ON grocery_marks WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'grocery_marks' AND id = NEW.key;
    INSERT INTO sync_outbox VALUES ('grocery_marks', NEW.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER grocery_marks_sync_delete;
  CREATE TRIGGER grocery_marks_sync_delete AFTER DELETE ON grocery_marks WHEN (SELECT applying FROM sync_state) = 0
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'grocery_marks' AND id = OLD.key;
    INSERT INTO sync_outbox VALUES ('grocery_marks', OLD.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER settings_sync_insert;
  CREATE TRIGGER settings_sync_insert AFTER INSERT ON settings WHEN (SELECT applying FROM sync_state) = 0 AND NEW.key IN ('diets', 'allergies', 'tracking', 'kcalGoal', 'macroSplit', 'body', 'staples', 'shareImports', 'units')
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'settings' AND id = NEW.key;
    INSERT INTO sync_outbox VALUES ('settings', NEW.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER settings_sync_update;
  CREATE TRIGGER settings_sync_update AFTER UPDATE ON settings WHEN (SELECT applying FROM sync_state) = 0 AND NEW.key IN ('diets', 'allergies', 'tracking', 'kcalGoal', 'macroSplit', 'body', 'staples', 'shareImports', 'units')
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'settings' AND id = NEW.key;
    INSERT INTO sync_outbox VALUES ('settings', NEW.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER settings_sync_delete;
  CREATE TRIGGER settings_sync_delete AFTER DELETE ON settings WHEN (SELECT applying FROM sync_state) = 0 AND OLD.key IN ('diets', 'allergies', 'tracking', 'kcalGoal', 'macroSplit', 'body', 'staples', 'shareImports', 'units')
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'settings' AND id = OLD.key;
    INSERT INTO sync_outbox VALUES ('settings', OLD.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  `,
  `
  -- Authors saved as numeric account ids ("@6823910912191529990") before handles were read right.
  -- TikTok links carry the handle; other posts lose the number and show the platform instead.
  UPDATE recipes SET source_author = '@' || substr(substr(source_url, instr(source_url, '/@') + 2), 1, instr(substr(source_url, instr(source_url, '/@') + 2), '/') - 1)
    WHERE source_author GLOB '@[0-9]*' AND NOT source_author GLOB '@*[^0-9]*' AND source_platform = 'tiktok' AND instr(source_url, '/@') > 0 AND instr(substr(source_url, instr(source_url, '/@') + 2), '/') > 1;
  UPDATE recipes SET source_author = NULL WHERE source_author GLOB '@[0-9]*' AND NOT source_author GLOB '@*[^0-9]*';
  `,
  `
  -- Water tracking syncs with the other settings.
  DROP TRIGGER settings_sync_insert;
  CREATE TRIGGER settings_sync_insert AFTER INSERT ON settings WHEN (SELECT applying FROM sync_state) = 0 AND NEW.key IN ('diets', 'allergies', 'tracking', 'kcalGoal', 'macroSplit', 'body', 'staples', 'shareImports', 'units', 'trackWater', 'waterGoal', 'water')
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'settings' AND id = NEW.key;
    INSERT INTO sync_outbox VALUES ('settings', NEW.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER settings_sync_update;
  CREATE TRIGGER settings_sync_update AFTER UPDATE ON settings WHEN (SELECT applying FROM sync_state) = 0 AND NEW.key IN ('diets', 'allergies', 'tracking', 'kcalGoal', 'macroSplit', 'body', 'staples', 'shareImports', 'units', 'trackWater', 'waterGoal', 'water')
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'settings' AND id = NEW.key;
    INSERT INTO sync_outbox VALUES ('settings', NEW.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER settings_sync_delete;
  CREATE TRIGGER settings_sync_delete AFTER DELETE ON settings WHEN (SELECT applying FROM sync_state) = 0 AND OLD.key IN ('diets', 'allergies', 'tracking', 'kcalGoal', 'macroSplit', 'body', 'staples', 'shareImports', 'units', 'trackWater', 'waterGoal', 'water')
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'settings' AND id = OLD.key;
    INSERT INTO sync_outbox VALUES ('settings', OLD.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  `,
  `
  -- Cooking once for several meals: a meal eaten from food cooked at another one points at it.
  -- No foreign key, so sync can bring the two in any order; removing the cooking removes these.
  ALTER TABLE meal_entries ADD COLUMN cook_id TEXT;
  CREATE INDEX meal_entries_cook ON meal_entries (cook_id);
  -- Copies of shared recipes follow them: which one (rcp_…), at which version, and the fields the
  -- cook changed themselves (a JSON list), which updates leave alone.
  ALTER TABLE recipes ADD COLUMN rcp_id TEXT;
  ALTER TABLE recipes ADD COLUMN rcp_version INTEGER;
  ALTER TABLE recipes ADD COLUMN edited TEXT;
  CREATE INDEX recipes_rcp ON recipes (rcp_id);
  -- How many people the cook feeds syncs with the other settings.
  DROP TRIGGER settings_sync_insert;
  CREATE TRIGGER settings_sync_insert AFTER INSERT ON settings WHEN (SELECT applying FROM sync_state) = 0 AND NEW.key IN ('diets', 'allergies', 'tracking', 'kcalGoal', 'macroSplit', 'body', 'staples', 'shareImports', 'units', 'trackWater', 'waterGoal', 'water', 'household')
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'settings' AND id = NEW.key;
    INSERT INTO sync_outbox VALUES ('settings', NEW.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER settings_sync_update;
  CREATE TRIGGER settings_sync_update AFTER UPDATE ON settings WHEN (SELECT applying FROM sync_state) = 0 AND NEW.key IN ('diets', 'allergies', 'tracking', 'kcalGoal', 'macroSplit', 'body', 'staples', 'shareImports', 'units', 'trackWater', 'waterGoal', 'water', 'household')
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'settings' AND id = NEW.key;
    INSERT INTO sync_outbox VALUES ('settings', NEW.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  DROP TRIGGER settings_sync_delete;
  CREATE TRIGGER settings_sync_delete AFTER DELETE ON settings WHEN (SELECT applying FROM sync_state) = 0 AND OLD.key IN ('diets', 'allergies', 'tracking', 'kcalGoal', 'macroSplit', 'body', 'staples', 'shareImports', 'units', 'trackWater', 'waterGoal', 'water', 'household')
  BEGIN
    DELETE FROM sync_outbox WHERE kind = 'settings' AND id = OLD.key;
    INSERT INTO sync_outbox VALUES ('settings', OLD.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  END;
  `,
  `
  -- Copies of recipes their creator had taken down keep only the title, credit and link.
  ALTER TABLE recipes ADD COLUMN removed_at TEXT;
  `,
  `
  -- A video's recipe read from the creator's site: that page, shown as "Full recipe on …".
  ALTER TABLE recipes ADD COLUMN source_recipe_url TEXT;
  `,
  `
  -- Links handed to the server to read (POST /import/jobs): saved to the Library when they're ready,
  -- into these collections, even if the import screen was closed. This phone only, not synced.
  CREATE TABLE pending_imports (
    job_id TEXT PRIMARY KEY NOT NULL,
    url TEXT NOT NULL,
    collection_ids TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  `,
  `
  -- What a quick add was made of (the foods AI counted or the cook typed), as JSON, so the meal
  -- can be opened later to see or change them. Null for recipes and older quick adds.
  ALTER TABLE meal_entries ADD COLUMN items TEXT;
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
}
