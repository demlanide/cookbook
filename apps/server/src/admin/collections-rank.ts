import type { Db } from '../db';

/**
 * Discover collections (A5): their order and score. Collections are the Edits; only live ones are
 * shown in the app, in the order picked here: by hand (manual_rank) or by score.
 */

/** score = SAVE_WEIGHT · saves/views · 100 + REACH_WEIGHT · log10(views), over the last SCORE_DAYS days. */
export const SCORE = { SAVE_WEIGHT: 0.7, REACH_WEIGHT: 3, DAYS: 7, NEW_BOOST_HOURS: 48 };

export type RankMode = 'manual' | 'auto';

export function rankMode(db: Db): RankMode {
  const row = db.prepare(`SELECT value FROM admin_settings WHERE key = 'discover_mode'`).get() as
    | { value: string }
    | undefined;
  return row?.value === 'auto' ? 'auto' : 'manual';
}

export function setRankMode(db: Db, mode: RankMode) {
  db.prepare(
    `INSERT INTO admin_settings (key, value) VALUES ('discover_mode', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
  ).run(mode);
}

export type CollectionStats = { views: number; saves: number; score: number | null };

/** Views and saves of a collection over the last SCORE.DAYS days, and the score they give. */
export function collectionStats(db: Db, id: string, now = Date.now()): CollectionStats {
  const since = new Date(now - SCORE.DAYS * 86_400_000).toISOString();
  const views = (
    db
      .prepare(`SELECT count(*) AS n FROM app_events WHERE name = 'discover_collection_view' AND collection_id = ? AND at >= ?`)
      .get(id, since) as { n: number }
  ).n;
  const saves = (
    db
      .prepare(`SELECT coalesce(sum(count), 0) AS n FROM recipe_saves WHERE saved_from = ? AND day >= ?`)
      .get(`discover:${id}`, since.slice(0, 10)) as { n: number }
  ).n;
  return { views, saves, score: scoreOf(views, saves) };
}

export function scoreOf(views: number, saves: number): number | null {
  if (views <= 0) return null;
  const value = SCORE.SAVE_WEIGHT * (saves / views) * 100 + SCORE.REACH_WEIGHT * Math.log10(views);
  return Math.round(value * 10) / 10;
}

/** Hourly: stores every collection's score (null with no views). */
export function recomputeScores(db: Db, now = Date.now()) {
  const ids = db.prepare('SELECT id FROM edits').all() as { id: string }[];
  const set = db.prepare('UPDATE edits SET score = ? WHERE id = ?');
  for (const { id } of ids) set.run(collectionStats(db, id, now).score, id);
}

/** Every minute: scheduled collections whose time has come go live. Returns how many did. */
export function publishDue(db: Db, now = Date.now()): number {
  const at = new Date(now).toISOString();
  return db
    .prepare(
      `UPDATE edits SET status = 'live', published_at = coalesce(publish_at, ?)
       WHERE status = 'scheduled' AND publish_at IS NOT NULL AND publish_at <= ?`,
    )
    .run(at, at).changes;
}

type EditRow = { id: string; number: number; published_at: string; manual_rank: number | null; score: number | null };

/** Every edit sorted for the chosen mode; live-only when `liveOnly`. */
export function orderedEdits(db: Db, opts: { liveOnly?: boolean; now?: number } = {}): string[] {
  const now = opts.now ?? Date.now();
  const rows = db
    .prepare(`SELECT id, number, published_at, manual_rank, score FROM edits ${opts.liveOnly ? `WHERE status = 'live'` : ''}`)
    .all() as EditRow[];
  const byManual = (a: EditRow, b: EditRow) =>
    (a.manual_rank ?? Number.MAX_SAFE_INTEGER) - (b.manual_rank ?? Number.MAX_SAFE_INTEGER) || b.number - a.number;
  if (rankMode(db) === 'manual') return rows.sort(byManual).map((r) => r.id);
  // Auto: a new collection without views comes first for 48 hours so it gets seen, then by score.
  const fresh = (r: EditRow) =>
    r.score === null && now - Date.parse(r.published_at) < SCORE.NEW_BOOST_HOURS * 3_600_000 ? 1 : 0;
  return rows
    .sort((a, b) => fresh(b) - fresh(a) || (b.score ?? -1) - (a.score ?? -1) || b.number - a.number)
    .map((r) => r.id);
}

/** Saves the order the arrows produced: manual_rank 1, 2, 3… for these ids, the rest after. */
export function setManualOrder(db: Db, ids: string[]) {
  const set = db.prepare('UPDATE edits SET manual_rank = ? WHERE id = ?');
  db.transaction(() => {
    db.prepare('UPDATE edits SET manual_rank = NULL').run();
    ids.forEach((id, i) => set.run(i + 1, id));
  })();
}

/** Moves one collection up (-1) or down (+1) in the manual order of all collections. */
export function moveCollection(db: Db, id: string, dir: -1 | 1) {
  const prev = rankMode(db);
  // The arrows act on the manual order, whatever the current mode shows.
  setRankMode(db, 'manual');
  const ids = orderedEdits(db);
  setRankMode(db, prev);
  const i = ids.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  setManualOrder(db, ids);
}

let started: Db | null = null;

/** Starts the minute (scheduled → live) and hourly (scores) timers once per server. Not in tests. */
export function startCollectionTimers(db: Db) {
  if (started === db || process.env.VITEST) return;
  started = db;
  publishDue(db);
  recomputeScores(db);
  setInterval(() => publishDue(db), 60_000).unref();
  setInterval(() => recomputeScores(db), 3_600_000).unref();
}

