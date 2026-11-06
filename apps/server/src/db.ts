import Database from 'better-sqlite3';

export type Db = Database.Database;

/**
 * Ordered schema migrations. Never edit a shipped entry: append a new one.
 * The index + 1 is stored in PRAGMA user_version.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY NOT NULL,
    email TEXT UNIQUE,
    apple_sub TEXT UNIQUE,
    name TEXT,
    created_at TEXT NOT NULL
  );

  -- Bearer tokens, stored hashed.
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    last_used_at TEXT NOT NULL
  );
  CREATE INDEX sessions_user ON sessions (user_id);

  -- One pending sign-in code per address, stored hashed.
  CREATE TABLE email_codes (
    email TEXT PRIMARY KEY NOT NULL,
    code_hash TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0
  );
  `,
  `
  -- Recipes read from public links. 'pending' until someone saves one, 'live' in Discover,
  -- 'removed' at the creator's request (and never brought back by a later import).
  CREATE TABLE discover_recipes (
    id TEXT PRIMARY KEY NOT NULL,
    source_url TEXT NOT NULL UNIQUE,
    platform TEXT NOT NULL,
    author TEXT,
    title TEXT NOT NULL,
    servings INTEGER NOT NULL,
    total_minutes INTEGER,
    ingredients TEXT NOT NULL,
    steps TEXT NOT NULL,
    nutrition TEXT,
    image_url TEXT,
    view_count INTEGER,
    posted_at TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    credit_name TEXT,
    credit_url TEXT,
    verified INTEGER NOT NULL DEFAULT 0,
    save_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX discover_status ON discover_recipes (status);
  CREATE INDEX discover_author ON discover_recipes (platform, author);

  CREATE TABLE follows (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    creator TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, creator)
  );

  -- "Is this your recipe?" requests, handled by hand after the creator confirms by DM.
  CREATE TABLE creator_requests (
    id TEXT PRIMARY KEY NOT NULL,
    recipe_id TEXT NOT NULL REFERENCES discover_recipes (id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    credit_to TEXT,
    email TEXT NOT NULL,
    code TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    resolved_at TEXT
  );

  -- The Edit: numbered, hand-picked collections.
  CREATE TABLE edits (
    id TEXT PRIMARY KEY NOT NULL,
    number INTEGER NOT NULL UNIQUE,
    title TEXT NOT NULL,
    blurb TEXT NOT NULL,
    published_at TEXT NOT NULL
  );
  CREATE TABLE edit_recipes (
    edit_id TEXT NOT NULL REFERENCES edits (id) ON DELETE CASCADE,
    recipe_id TEXT NOT NULL REFERENCES discover_recipes (id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    PRIMARY KEY (edit_id, recipe_id)
  );
  `,
  `
  -- A synced library: one row per record on the phone (recipe, collection, meal, ...).
  -- updated_at is when the phone changed it (the later edit wins); version orders changes for pulling.
  CREATE TABLE sync_records (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    data TEXT,
    deleted INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    version INTEGER NOT NULL,
    PRIMARY KEY (user_id, kind, id)
  );
  CREATE INDEX sync_records_version ON sync_records (user_id, version);
  CREATE TABLE sync_counter (n INTEGER NOT NULL);
  INSERT INTO sync_counter VALUES (0);
  `,
  `
  -- Dinner Shelf Premium, sold through Stripe Checkout on the web and kept in step by Stripe webhooks.
  CREATE TABLE subscriptions (
    user_id TEXT PRIMARY KEY NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    stripe_customer_id TEXT,
    stripe_subscription_id TEXT,
    status TEXT NOT NULL,
    trial_end TEXT,
    current_period_end TEXT,
    cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX subscriptions_customer ON subscriptions (stripe_customer_id);

  -- Free imports used per month, by account or, signed out, by device.
  CREATE TABLE import_usage (
    subject TEXT NOT NULL,
    month TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (subject, month)
  );
  `,
  `
  -- Authors saved as numeric account ids ("@6823910912191529990") before handles were read right.
  -- TikTok links carry the handle; other posts lose the number and show the platform instead.
  UPDATE discover_recipes SET author = '@' || substr(substr(source_url, instr(source_url, '/@') + 2), 1, instr(substr(source_url, instr(source_url, '/@') + 2), '/') - 1)
    WHERE author GLOB '@[0-9]*' AND NOT author GLOB '@*[^0-9]*' AND platform = 'tiktok' AND instr(source_url, '/@') > 0 AND instr(substr(source_url, instr(source_url, '/@') + 2), '/') > 1;
  UPDATE discover_recipes SET author = NULL WHERE author GLOB '@[0-9]*' AND NOT author GLOB '@*[^0-9]*';
  `,
  `
  -- Creators' profile pictures, read from their public profile and kept: the networks' links expire.
  -- No data means the last look found none; fetched_at says when to look again.
  CREATE TABLE creator_avatars (
    key TEXT PRIMARY KEY NOT NULL,
    mime TEXT,
    data BLOB,
    fetched_at INTEGER NOT NULL
  );
  `,
  `
  -- Kept recipes are served again to whoever brings the same post; every link seen points here.
  CREATE TABLE import_links (
    key TEXT PRIMARY KEY NOT NULL,
    recipe_id TEXT NOT NULL REFERENCES discover_recipes (id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  );
  CREATE INDEX import_links_recipe ON import_links (recipe_id);
  -- Set once a copy of the cover is kept on the server (data/covers/<id>.img).
  ALTER TABLE discover_recipes ADD COLUMN cover_mime TEXT;
  `,
];

export function openDb(file: string): Db {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

function migrate(db: Db) {
  const current = db.pragma('user_version', { simple: true }) as number;
  if (current >= MIGRATIONS.length) return;
  db.transaction(() => {
    for (let v = current; v < MIGRATIONS.length; v++) db.exec(MIGRATIONS[v]);
    db.pragma(`user_version = ${MIGRATIONS.length}`);
  })();
}

export const nowIso = () => new Date().toISOString();
