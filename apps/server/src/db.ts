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
  `
  -- The admin panel (A1–A6), see the spec "Dinner Shelf — ТЗ на админку".

  -- Shared recipes. rcp_id is the public, permanent id ("rcp_" + 8 hex). Statuses now:
  -- pending (read, not saved yet), live, needs_review, failed, hidden, removed.
  ALTER TABLE discover_recipes ADD COLUMN rcp_id TEXT;
  CREATE UNIQUE INDEX discover_recipes_rcp ON discover_recipes (rcp_id);
  ALTER TABLE discover_recipes ADD COLUMN discover_eligible INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE discover_recipes ADD COLUMN created_via TEXT NOT NULL DEFAULT 'user';
  ALTER TABLE discover_recipes ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
  -- After a Merge the old recipe points at the one it was merged into.
  ALTER TABLE discover_recipes ADD COLUMN merged_into TEXT;

  -- Every re-parse or hand edit keeps the version it replaced.
  CREATE TABLE recipe_versions (
    recipe_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    data TEXT NOT NULL,
    by_admin TEXT,
    reason TEXT NOT NULL,
    at TEXT NOT NULL,
    PRIMARY KEY (recipe_id, version)
  );

  -- Saves of a shared recipe, by day, the link it came through and where from
  -- (share, discover:<collection id>, import).
  CREATE TABLE recipe_saves (
    recipe_id TEXT NOT NULL REFERENCES discover_recipes (id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    link_key TEXT NOT NULL DEFAULT '',
    saved_from TEXT NOT NULL DEFAULT 'share',
    count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (recipe_id, day, link_key, saved_from)
  );

  -- Content authors (not app users).
  CREATE TABLE creators (
    platform TEXT NOT NULL,
    handle TEXT NOT NULL,
    verified INTEGER NOT NULL DEFAULT 0,
    page_enabled INTEGER NOT NULL DEFAULT 0,
    do_not_import INTEGER NOT NULL DEFAULT 0,
    site_url TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (platform, handle)
  );

  -- Creator claims (A6) grow out of creator_requests: status new / in_review / resolved.
  ALTER TABLE creator_requests ADD COLUMN resolution TEXT;
  ALTER TABLE creator_requests ADD COLUMN verification TEXT NOT NULL DEFAULT 'pending';
  ALTER TABLE creator_requests ADD COLUMN internal_note TEXT;
  ALTER TABLE creator_requests ADD COLUMN source TEXT NOT NULL DEFAULT 'app';
  ALTER TABLE creator_requests ADD COLUMN updated_at TEXT;
  CREATE TABLE claim_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    claim_id TEXT NOT NULL REFERENCES creator_requests (id) ON DELETE CASCADE,
    at TEXT NOT NULL,
    admin_id TEXT,
    action TEXT NOT NULL,
    note TEXT
  );

  -- Discover import (A4): a job of up to 25 posts, one task per post.
  CREATE TABLE import_jobs (
    id TEXT PRIMARY KEY NOT NULL,
    mode TEXT NOT NULL,
    platform TEXT,
    handle TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'running'
  );
  CREATE TABLE import_tasks (
    id TEXT PRIMARY KEY NOT NULL,
    job_id TEXT NOT NULL REFERENCES import_jobs (id) ON DELETE CASCADE,
    post_id TEXT,
    url TEXT NOT NULL,
    caption TEXT,
    thumbnail_url TEXT,
    status TEXT NOT NULL DEFAULT 'queued',
    recipe_id TEXT,
    error TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX import_tasks_job ON import_tasks (job_id);

  -- Discover collections (A5) are the Edits, now with a lifecycle and an order.
  ALTER TABLE edits ADD COLUMN slug TEXT;
  ALTER TABLE edits ADD COLUMN status TEXT NOT NULL DEFAULT 'live';
  ALTER TABLE edits ADD COLUMN publish_at TEXT;
  ALTER TABLE edits ADD COLUMN manual_rank INTEGER;
  ALTER TABLE edits ADD COLUMN score REAL;
  CREATE TABLE admin_settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );

  -- The team, its sessions and everything it changes.
  CREATE TABLE admin_users (
    id TEXT PRIMARY KEY NOT NULL,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    disabled INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE admin_sessions (
    token_hash TEXT PRIMARY KEY NOT NULL,
    admin_id TEXT NOT NULL REFERENCES admin_users (id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    last_used_at TEXT NOT NULL
  );
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    admin_id TEXT,
    action TEXT NOT NULL,
    object_type TEXT NOT NULL,
    object_id TEXT NOT NULL,
    before TEXT,
    after TEXT
  );
  CREATE INDEX audit_log_object ON audit_log (object_type, object_id);

  -- Events from the app (recipe and collection stats) and the landing page (A1).
  CREATE TABLE app_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    subject TEXT,
    name TEXT NOT NULL,
    recipe_id TEXT,
    collection_id TEXT,
    props TEXT
  );
  CREATE INDEX app_events_name ON app_events (name, at);
  CREATE TABLE landing_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    name TEXT NOT NULL,
    visitor_id TEXT,
    session_id TEXT,
    path TEXT,
    referrer TEXT,
    utm_source TEXT,
    utm_medium TEXT,
    utm_campaign TEXT,
    device TEXT,
    country TEXT,
    section TEXT,
    store TEXT,
    placement TEXT,
    question_id TEXT
  );
  CREATE INDEX landing_events_at ON landing_events (at);
  -- Daily aggregates the admin reads: metric by day and up to two dimensions.
  CREATE TABLE landing_daily (
    day TEXT NOT NULL,
    metric TEXT NOT NULL,
    dim1 TEXT NOT NULL DEFAULT '',
    dim2 TEXT NOT NULL DEFAULT '',
    value REAL NOT NULL,
    PRIMARY KEY (day, metric, dim1, dim2)
  );

  -- Users and payments (A2): where they came from, when last seen, and Stripe's money movements.
  ALTER TABLE users ADD COLUMN acquisition TEXT;
  ALTER TABLE users ADD COLUMN platform TEXT;
  ALTER TABLE users ADD COLUMN last_active_at TEXT;
  ALTER TABLE subscriptions ADD COLUMN promo INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE transactions (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    net_cents INTEGER,
    currency TEXT NOT NULL DEFAULT 'usd',
    description TEXT,
    at TEXT NOT NULL
  );
  CREATE INDEX transactions_at ON transactions (at);
  `,
  `
  -- Creator claims (A6): what the claimant wrote, and the old statuses mapped to the new ones
  -- (pending → new; done/rejected → resolved with a resolution).
  ALTER TABLE creator_requests ADD COLUMN message TEXT;
  UPDATE creator_requests SET status = 'new' WHERE status = 'pending';
  UPDATE creator_requests SET resolution = CASE action WHEN 'remove' THEN 'removed' WHEN 'fix' THEN 'credited' ELSE 'page_created' END,
    status = 'resolved' WHERE status = 'done';
  UPDATE creator_requests SET resolution = 'rejected', status = 'resolved' WHERE status = 'rejected';
  `,
  `
  -- Premium by the month as well as by the year (for revenue: MRR, ARR).
  ALTER TABLE subscriptions ADD COLUMN interval TEXT;
  `,
  `
  -- Reports from anyone in Discover (App Store guideline 1.2). Anonymous: the subject (account,
  -- device or address) is kept only to limit reports and count distinct reporters.
  CREATE TABLE discover_reports (
    id TEXT PRIMARY KEY NOT NULL,
    recipe_id TEXT NOT NULL REFERENCES discover_recipes (id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    note TEXT,
    subject TEXT NOT NULL,
    created_at TEXT NOT NULL,
    resolved_at TEXT,
    resolved_by TEXT,
    resolution TEXT
  );
  CREATE INDEX discover_reports_open ON discover_reports (recipe_id) WHERE resolved_at IS NULL;
  CREATE INDEX discover_reports_subject ON discover_reports (subject, created_at);
  -- Reports took the recipe out of Discover: its status before, to put it back when they're dismissed.
  ALTER TABLE discover_recipes ADD COLUMN hidden_by_reports TEXT;
  `,
  `
  -- The page the recipe was read from when it isn't the post: a video whose caption links to a site.
  ALTER TABLE discover_recipes ADD COLUMN recipe_url TEXT;
  `,
  `
  -- Links people handed over to read on the server, so the phone needn't stay open (POST /import/jobs).
  CREATE TABLE link_imports (
    id TEXT PRIMARY KEY,
    subject TEXT NOT NULL,
    url TEXT NOT NULL,
    origin TEXT NOT NULL,
    status TEXT NOT NULL,
    result TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX link_imports_open ON link_imports (status) WHERE status != 'done';
  `,
  `
  -- The admin inbox: email to the addresses the legal pages name (support@, privacy@, …), received
  -- by Amazon SES, and the replies sent from the admin. A thread is one conversation with one person.
  CREATE TABLE mail_threads (
    id TEXT PRIMARY KEY NOT NULL,
    mailbox TEXT NOT NULL,
    subject TEXT NOT NULL,
    counterpart TEXT NOT NULL,
    counterpart_name TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    unread INTEGER NOT NULL DEFAULT 1,
    snippet TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    last_at TEXT NOT NULL
  );
  CREATE INDEX mail_threads_list ON mail_threads (status, mailbox, last_at);
  CREATE TABLE mail_messages (
    id TEXT PRIMARY KEY NOT NULL,
    thread_id TEXT NOT NULL REFERENCES mail_threads (id) ON DELETE CASCADE,
    direction TEXT NOT NULL,
    source_key TEXT UNIQUE,
    message_id TEXT,
    ses_id TEXT,
    refs TEXT,
    from_addr TEXT NOT NULL,
    from_name TEXT,
    reply_to TEXT,
    to_addrs TEXT NOT NULL,
    cc_addrs TEXT,
    subject TEXT NOT NULL,
    text_body TEXT,
    html_body TEXT,
    attachments TEXT NOT NULL DEFAULT '[]',
    spam INTEGER NOT NULL DEFAULT 0,
    admin_id TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX mail_messages_thread ON mail_messages (thread_id, created_at);
  CREATE INDEX mail_messages_mid ON mail_messages (message_id);
  CREATE INDEX mail_messages_ses ON mail_messages (ses_id);
  `,
  `
  -- Sign in with Google on Android: the Google account's stable id.
  ALTER TABLE users ADD COLUMN google_sub TEXT;
  CREATE UNIQUE INDEX users_google_sub ON users (google_sub) WHERE google_sub IS NOT NULL;
  `,
  `
  -- Android purchases through Google Play's external content links program (US). The token Play
  -- gives the app before it links out, kept under a ref that rides on the Stripe subscription.
  CREATE TABLE play_link_tokens (
    ref TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    token TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  -- Every payment and refund on those subscriptions, reported to Google (externaltransactions API).
  -- external_id is what Google knows it by: the subscription id for the first, the invoice for later.
  CREATE TABLE play_reports (
    external_id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL,
    subscription_id TEXT NOT NULL,
    invoice_id TEXT,
    amount_cents INTEGER NOT NULL,
    refunded_cents INTEGER NOT NULL DEFAULT 0,
    path TEXT NOT NULL,
    body TEXT NOT NULL,
    status TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TEXT NOT NULL,
    reported_at TEXT
  );
  CREATE INDEX play_reports_pending ON play_reports (created_at) WHERE status = 'pending';
  CREATE INDEX play_reports_invoice ON play_reports (invoice_id);
  `,
  `
  -- The founding offer's /start pages: which arm a visitor saw, and the ad (utm_content).
  ALTER TABLE landing_events ADD COLUMN arm TEXT;
  ALTER TABLE landing_events ADD COLUMN utm_content TEXT;
  -- Checkouts paid from the /start pages, one per Stripe Checkout Session, for the per-arm funnel.
  -- payment_ref is the payment intent (Lifetime) or the first invoice (Year, Month), to match refunds.
  CREATE TABLE offer_purchases (
    session_id TEXT PRIMARY KEY NOT NULL,
    at TEXT NOT NULL,
    user_id TEXT,
    arm TEXT NOT NULL,
    plan TEXT NOT NULL,
    utm_source TEXT,
    utm_medium TEXT,
    utm_campaign TEXT,
    utm_content TEXT,
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL,
    payment_ref TEXT,
    refunded INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX offer_purchases_at ON offer_purchases (at);
  CREATE INDEX offer_purchases_ref ON offer_purchases (payment_ref);
  `,
  `
  -- Android testers from the landing page's Google Play buttons, while the app is in testing on Play.
  -- An address is 'pending' until its emailed code comes back, then 'verified'. The team writes to
  -- each one and grants Premium by hand; contacted_at and premium_granted_at only record that.
  CREATE TABLE android_testers (
    email TEXT PRIMARY KEY NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    code_hash TEXT,
    sent_at TEXT,
    expires_at TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    verified_at TEXT,
    placement TEXT,
    utm_source TEXT,
    utm_medium TEXT,
    utm_campaign TEXT,
    utm_content TEXT,
    country TEXT,
    device TEXT,
    visitor_id TEXT,
    session_id TEXT,
    contacted_at TEXT,
    premium_granted_at TEXT,
    note TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX android_testers_list ON android_testers (status, verified_at);
  `,
  `
  -- Packs Open Food Facts doesn't have, added by people from the label. Everyone's own entry is theirs
  -- at once; others only see it (shared = 1) when it is just what was read from the photo, untouched.
  CREATE TABLE products (
    code TEXT NOT NULL,
    subject TEXT NOT NULL,
    product TEXT NOT NULL,
    shared INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (code, subject)
  );
  CREATE INDEX products_shared ON products (code, shared, updated_at);

  -- What was read from a label's photo, to tell an untouched entry from an edited one.
  CREATE TABLE product_reads (
    code TEXT NOT NULL,
    subject TEXT NOT NULL,
    label TEXT NOT NULL,
    at TEXT NOT NULL,
    PRIMARY KEY (code, subject)
  );
  `,
  `
  -- Premium bought through Apple (every App Store but the US one). provider is 'apple' for those, null for
  -- Stripe and gifts. apple_signed_at is when Apple signed the last news, so older ones arriving late are skipped.
  ALTER TABLE subscriptions ADD COLUMN provider TEXT;
  ALTER TABLE subscriptions ADD COLUMN apple_original_id TEXT;
  ALTER TABLE subscriptions ADD COLUMN apple_signed_at INTEGER;
  CREATE UNIQUE INDEX subscriptions_apple ON subscriptions (apple_original_id) WHERE apple_original_id IS NOT NULL;
  `,
  `
  -- Accounts of the team and of store reviewers: left out of the admin's lists and numbers unless asked for.
  ALTER TABLE users ADD COLUMN tester INTEGER NOT NULL DEFAULT 0;
  -- Everyone who signed up before the first release to customers.
  UPDATE users SET tester = 1 WHERE created_at < '2026-12-14';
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
