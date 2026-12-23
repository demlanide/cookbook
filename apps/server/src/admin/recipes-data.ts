import {
  parseAmount,
  type ImportResponse,
  type Ingredient,
  type Nutrition,
  type SourcePlatform,
  type Step,
} from '@dinnershelf/shared';

import { coverRoute } from '../covers';
import { nowIso, type Db } from '../db';
import { linkKey } from '../import-cache';
import { importRecipe, type ImportDeps } from '../import/pipeline';

import { audit, auditFor, type AuditRow } from './audit';
import type { Admin } from './auth';
import { snapshotVersion } from './rcp';

/** A3: the shared recipe library — every row of discover_recipes that isn't merged away. */

export const RECIPE_STATUSES = ['pending', 'live', 'needs_review', 'failed', 'hidden', 'removed'] as const;
export type RecipeStatus = (typeof RECIPE_STATUSES)[number];

/** Status tabs of the list. "All" also holds pending (read, nobody saved it yet) and removed. */
export const STATUS_TABS = [
  ['all', 'All'],
  ['live', 'Live'],
  ['needs_review', 'Needs review'],
  ['failed', 'Failed'],
  ['hidden', 'Hidden'],
  ['reported', 'Reported'],
] as const;
export type StatusTab = (typeof STATUS_TABS)[number][0];

export const PLATFORM_TABS = [
  ['all', 'All sources'],
  ['tiktok', 'TikTok'],
  ['instagram', 'Instagram'],
  ['youtube', 'YouTube'],
  ['pinterest', 'Pinterest'],
  ['website', 'Websites'],
] as const;

export type RecipeRow = {
  id: string;
  rcp_id: string;
  source_url: string;
  platform: SourcePlatform;
  author: string | null;
  credit_name: string | null;
  credit_url: string | null;
  title: string;
  servings: number;
  total_minutes: number | null;
  ingredients: string;
  steps: string;
  nutrition: string | null;
  image_url: string | null;
  cover_mime: string | null;
  status: RecipeStatus;
  discover_eligible: number;
  created_via: string;
  version: number;
  merged_into: string | null;
  /** Reports took it out of Discover; its status before, to restore when they're dismissed. */
  hidden_by_reports: string | null;
  save_count: number;
  created_at: string;
  updated_at: string;
};

export type ListItem = {
  rcpId: string;
  title: string;
  creator: string | null;
  platform: SourcePlatform;
  image: string | null;
  saves: number;
  links: number;
  status: RecipeStatus;
  parsedAt: string;
};

export const imageOf = (r: Pick<RecipeRow, 'id' | 'cover_mime' | 'image_url'>) =>
  r.cover_mime ? coverRoute(r.id) : r.image_url;
const creatorOf = (r: Pick<RecipeRow, 'credit_name' | 'author'>) => r.credit_name ?? r.author;

function toItem(r: RecipeRow & { links: number }): ListItem {
  return {
    rcpId: r.rcp_id,
    title: r.title,
    creator: creatorOf(r),
    platform: r.platform,
    image: imageOf(r),
    saves: r.save_count,
    links: r.links,
    status: r.status,
    parsedAt: r.created_at,
  };
}

const LINKS = '(SELECT count(*) FROM import_links l WHERE l.recipe_id = r.id) AS links';

/**
 * Search by title, rcp_id, author or any link to the post (links go through the same
 * normalization as imports). Most saved first.
 */
export function listRecipes(
  db: Db,
  q: { status?: string; platform?: string; q?: string; limit?: number; offset?: number } = {},
): { total: number; items: ListItem[] } {
  const where = ['r.merged_into IS NULL'];
  const params: unknown[] = [];
  if (q.status === 'reported') {
    where.push('r.id IN (SELECT recipe_id FROM discover_reports WHERE resolved_at IS NULL)');
  } else if (q.status && q.status !== 'all') {
    where.push('r.status = ?');
    params.push(q.status);
  }
  if (q.platform && q.platform !== 'all') {
    where.push('r.platform = ?');
    params.push(q.platform);
  }
  const text = q.q?.trim();
  if (text) {
    const key = /[./]/.test(text) ? linkKey(text) : null;
    const like = `%${text.toLowerCase()}%`;
    const parts = [
      'lower(r.title) LIKE ?',
      'lower(r.rcp_id) = ?',
      "lower(coalesce(r.credit_name, '')) LIKE ?",
      "lower(coalesce(r.author, '')) LIKE ?",
      'r.source_url = ?',
    ];
    params.push(like, text.toLowerCase(), like, like, text);
    if (key) {
      parts.push('r.id IN (SELECT recipe_id FROM import_links WHERE key = ?)');
      params.push(key);
    }
    where.push(`(${parts.join(' OR ')})`);
  }
  const sql = `FROM discover_recipes r WHERE ${where.join(' AND ')}`;
  const total = (db.prepare(`SELECT count(*) AS n ${sql}`).get(...params) as { n: number }).n;
  const rows = db
    .prepare(`SELECT r.*, ${LINKS} ${sql} ORDER BY r.save_count DESC, r.created_at DESC LIMIT ? OFFSET ?`)
    .all(...params, q.limit ?? 50, q.offset ?? 0) as (RecipeRow & { links: number })[];
  return { total, items: rows.map(toItem) };
}

/** Header numbers: how big the library is, how much dedup saves, what waits for review. */
export function libraryStats(db: Db, now = Date.now()) {
  const since = new Date(now - 30 * 86_400_000).toISOString();
  const one = (sql: string, ...p: unknown[]) => (db.prepare(sql).get(...p) as { n: number | null }).n ?? 0;
  return {
    unique: one('SELECT count(*) AS n FROM discover_recipes WHERE merged_into IS NULL'),
    newIn30: one('SELECT count(*) AS n FROM discover_recipes WHERE merged_into IS NULL AND created_at >= ?', since),
    links: one('SELECT count(*) AS n FROM import_links'),
    saves30: one('SELECT sum(count) AS n FROM recipe_saves WHERE day >= ?', since.slice(0, 10)),
    needsReview: one(
      `SELECT count(*) AS n FROM discover_recipes WHERE status = 'needs_review' AND merged_into IS NULL`,
    ),
    reported: openReportCount(db),
  };
}

/** Recipes with reports nobody has looked at yet (the Reported tab and the menu badge). */
export function openReportCount(db: Db): number {
  return (
    db.prepare('SELECT count(DISTINCT recipe_id) AS n FROM discover_reports WHERE resolved_at IS NULL').get() as {
      n: number;
    }
  ).n;
}

export function findByRcp(db: Db, rcpId: string): RecipeRow | null {
  return (db.prepare('SELECT * FROM discover_recipes WHERE rcp_id = ?').get(rcpId) as RecipeRow | undefined) ?? null;
}

export type RecipeDetail = {
  row: RecipeRow;
  image: string | null;
  creator: string | null;
  ingredients: Ingredient[];
  steps: Step[];
  nutrition: Nutrition | null;
  saves: number;
  /** New saves per day for the last 30 days, oldest first. */
  spark: number[];
  inMealPlans: number;
  cooked: number;
  links: { key: string; saves: number }[];
  versions: { version: number; reason: string; at: string; by: string | null }[];
  history: AuditRow[];
  openClaim: { id: string; action: string; created_at: string } | null;
  mergedInto: string | null;
  /** Reports from people in Discover that nobody has handled yet, newest first. */
  reports: OpenReport[];
};

export type OpenReport = { reason: string; note: string | null; created_at: string };

export const REPORT_REASON_LABEL: Record<string, string> = {
  offensive: 'Offensive or inappropriate',
  spam: 'Spam or not a recipe',
  not_a_recipe: 'Not a recipe',
  wrong_info: 'Wrong or dangerous information',
  copyright: 'Copyright',
  other: 'Something else',
};

export function recipeDetail(db: Db, rcpId: string, now = Date.now()): RecipeDetail | null {
  const row = findByRcp(db, rcpId);
  if (!row) return null;
  const days = Array.from({ length: 30 }, (_, i) => new Date(now - (29 - i) * 86_400_000).toISOString().slice(0, 10));
  const byDay = new Map(
    (
      db
        .prepare('SELECT day, sum(count) AS n FROM recipe_saves WHERE recipe_id = ? AND day >= ? GROUP BY day')
        .all(row.id, days[0]) as { day: string; n: number }[]
    ).map((r) => [r.day, r.n]),
  );
  const events = (name: string) =>
    (
      db
        .prepare('SELECT count(*) AS n FROM app_events WHERE name = ? AND recipe_id IN (?, ?)')
        .get(name, row.id, row.rcp_id) as {
        n: number;
      }
    ).n;
  const savesByKey = new Map(
    (
      db
        .prepare(`SELECT link_key, sum(count) AS n FROM recipe_saves WHERE recipe_id = ? GROUP BY link_key`)
        .all(row.id) as { link_key: string; n: number }[]
    ).map((r) => [r.link_key, r.n]),
  );
  const links = (
    db.prepare('SELECT key FROM import_links WHERE recipe_id = ? ORDER BY created_at').all(row.id) as { key: string }[]
  ).map((l) => ({ key: l.key, saves: savesByKey.get(l.key) ?? 0 }));
  const versions = db
    .prepare(
      `SELECT v.version, v.reason, v.at, a.name AS by FROM recipe_versions v LEFT JOIN admin_users a ON a.id = v.by_admin
         WHERE v.recipe_id = ? ORDER BY v.version DESC`,
    )
    .all(row.id) as { version: number; reason: string; at: string; by: string | null }[];
  const openClaim =
    (db
      .prepare(
        `SELECT id, action, created_at FROM creator_requests
         WHERE recipe_id = ? AND status IN ('new', 'pending', 'in_review') ORDER BY created_at DESC`,
      )
      .get(row.id) as { id: string; action: string; created_at: string } | undefined) ?? null;
  const merged = row.merged_into
    ? ((
        db.prepare('SELECT rcp_id FROM discover_recipes WHERE id = ?').get(row.merged_into) as
          { rcp_id: string } | undefined
      )?.rcp_id ?? null)
    : null;
  return {
    row,
    image: imageOf(row),
    creator: creatorOf(row),
    ingredients: JSON.parse(row.ingredients) as Ingredient[],
    steps: JSON.parse(row.steps) as Step[],
    nutrition: row.nutrition ? (JSON.parse(row.nutrition) as Nutrition) : null,
    saves: row.save_count,
    spark: days.map((d) => byDay.get(d) ?? 0),
    inMealPlans: events('meal_planned'),
    cooked: events('cook_finished'),
    links,
    versions,
    history: auditFor(db, 'recipe', row.rcp_id),
    openClaim,
    mergedInto: merged,
    reports: db
      .prepare(
        `SELECT reason, note, created_at FROM discover_reports WHERE recipe_id = ? AND resolved_at IS NULL
         ORDER BY created_at DESC`,
      )
      .all(row.id) as OpenReport[],
  };
}

// ---------- Actions ----------

export class RecipeActionError extends Error {}

function mustFind(db: Db, rcpId: string): RecipeRow {
  const row = findByRcp(db, rcpId);
  if (!row) throw new RecipeActionError(`No recipe ${rcpId}`);
  if (row.merged_into) throw new RecipeActionError(`${rcpId} was merged into another recipe`);
  return row;
}

const snap = (r: RecipeRow) => ({
  status: r.status,
  discover_eligible: r.discover_eligible,
  title: r.title,
  version: r.version,
});

/** Approve (needs_review → live), Hide, Unhide, Discover-eligible on/off. */
export function setRecipeFlags(
  db: Db,
  admin: Admin,
  rcpId: string,
  change: { status?: RecipeStatus; discoverEligible?: boolean },
): RecipeRow {
  const before = mustFind(db, rcpId);
  // Removal and its undo belong to creator claims (A6), where the creator's request is on record.
  if (change.status === 'removed') throw new RecipeActionError('Removal goes through a creator claim (A6)');
  if (change.status && before.status === 'removed') {
    throw new RecipeActionError('Its creator asked to remove it; reopen the claim in A6 instead');
  }
  db.prepare(
    `UPDATE discover_recipes SET status = coalesce(?, status), discover_eligible = coalesce(?, discover_eligible),
       updated_at = ? WHERE id = ?`,
  ).run(
    change.status ?? null,
    change.discoverEligible === undefined ? null : change.discoverEligible ? 1 : 0,
    nowIso(),
    before.id,
  );
  // Deciding on a reported recipe handles its reports: hidden, or kept in Discover.
  if (change.status === 'hidden' || change.status === 'live') {
    resolveReports(db, admin, before.id, change.status === 'hidden' ? 'hidden' : 'kept');
  }
  const after = mustFind(db, rcpId);
  const action =
    change.status === 'live'
      ? before.status === 'hidden'
        ? 'recipe.unhide'
        : 'recipe.approve'
      : change.status === 'hidden'
        ? 'recipe.hide'
        : change.status
          ? `recipe.status.${change.status}`
          : 'recipe.discover_eligible';
  audit(db, admin, action, { type: 'recipe', id: rcpId }, snap(before), snap(after));
  return after;
}

function resolveReports(db: Db, admin: Admin, recipeId: string, resolution: string): number {
  const at = nowIso();
  db.prepare('UPDATE discover_recipes SET hidden_by_reports = NULL WHERE id = ?').run(recipeId);
  return db
    .prepare(
      `UPDATE discover_reports SET resolved_at = ?, resolved_by = ?, resolution = ?
       WHERE recipe_id = ? AND resolved_at IS NULL`,
    )
    .run(at, admin.id, resolution, recipeId).changes;
}

/**
 * The reports were wrong: they're closed, and a recipe they took out of Discover goes back to
 * how it was.
 */
export function dismissReports(db: Db, admin: Admin, rcpId: string): RecipeRow {
  const before = mustFind(db, rcpId);
  db.transaction(() => {
    if (before.hidden_by_reports && before.status === 'needs_review') {
      db.prepare('UPDATE discover_recipes SET status = ?, updated_at = ? WHERE id = ?').run(
        before.hidden_by_reports,
        nowIso(),
        before.id,
      );
    }
    const closed = resolveReports(db, admin, before.id, 'dismissed');
    if (closed === 0) throw new RecipeActionError('No open reports on this recipe');
    const after = mustFind(db, rcpId);
    audit(db, admin, 'recipe.reports_dismissed', { type: 'recipe', id: rcpId }, snap(before), {
      ...snap(after),
      reports: closed,
    });
  })();
  return mustFind(db, rcpId);
}

export type RecipeEdit = {
  title: string;
  servings: number;
  totalMinutes: number | null;
  ingredients: Ingredient[];
  steps: Step[];
  nutrition: Nutrition | null;
};

/** "2 cup | Rice" per line, or just "Rice". */
export function parseIngredientLines(text: string): Ingredient[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const bar = l.indexOf('|');
      if (bar < 0) return { name: l, quantity: null, unit: '' };
      const name = l.slice(bar + 1).trim();
      return { name, ...parseAmount(l.slice(0, bar)) };
    })
    .filter((i) => i.name);
}

export const ingredientLine = (i: Ingredient) =>
  i.quantity === null && !i.unit
    ? i.name
    : `${i.quantity ?? ''} ${i.unit}`.replace(/\s+/g, ' ').trim() + ` | ${i.name}`;

/** A hand edit: the old content becomes a version, rcp_id stays. */
export function editRecipe(db: Db, admin: Admin, rcpId: string, edit: RecipeEdit): RecipeRow {
  const before = mustFind(db, rcpId);
  // The form shows names only; an ingredient whose name stays keeps the English one behind it.
  const english = new Map((JSON.parse(before.ingredients) as Ingredient[]).map((i) => [i.name, i.en]));
  const ingredients = edit.ingredients.map((i) => {
    const en = i.en ?? english.get(i.name);
    return en ? { ...i, en } : i;
  });
  if (!edit.title.trim()) throw new RecipeActionError('A recipe needs a title');
  snapshotVersion(db, before.id, 'edit', admin.id);
  db.prepare(
    `UPDATE discover_recipes SET title = ?, servings = ?, total_minutes = ?, ingredients = ?, steps = ?, nutrition = ?,
       updated_at = ? WHERE id = ?`,
  ).run(
    edit.title.trim(),
    Math.max(1, Math.round(edit.servings) || 1),
    edit.totalMinutes,
    JSON.stringify(ingredients),
    JSON.stringify(edit.steps),
    edit.nutrition ? JSON.stringify(edit.nutrition) : null,
    nowIso(),
    before.id,
  );
  const after = mustFind(db, rcpId);
  audit(db, admin, 'recipe.edit', { type: 'recipe', id: rcpId }, contentOf(before), contentOf(after));
  return after;
}

const contentOf = (r: RecipeRow) => ({
  title: r.title,
  servings: r.servings,
  total_minutes: r.total_minutes,
  ingredients: JSON.parse(r.ingredients) as unknown,
  steps: JSON.parse(r.steps) as unknown,
  nutrition: r.nutrition ? (JSON.parse(r.nutrition) as unknown) : null,
});

/** Writes freshly read content onto a kept recipe (re-parse, or an import of a link we already had). */
export function writeParsedContent(db: Db, recipeId: string, result: Extract<ImportResponse, { ok: true }>) {
  const d = result.draft;
  db.prepare(
    `UPDATE discover_recipes SET title = ?, servings = ?, total_minutes = ?, ingredients = ?, steps = ?, nutrition = ?,
       author = coalesce(?, author), image_url = coalesce(?, image_url), updated_at = ? WHERE id = ?`,
  ).run(
    d.title,
    d.servings,
    d.totalMinutes,
    JSON.stringify(d.ingredients),
    JSON.stringify(d.steps),
    d.nutrition ? JSON.stringify(d.nutrition) : null,
    d.source.author,
    result.thumbnailUrl,
    nowIso(),
    recipeId,
  );
}

/** Re-parse: read the post again; the old content becomes a version, rcp_id stays. */
export async function reparseRecipe(db: Db, admin: Admin, rcpId: string, deps: ImportDeps) {
  const before = mustFind(db, rcpId);
  const result = await importRecipe(before.source_url, deps);
  if (!result.ok) {
    audit(db, admin, 'recipe.reparse_failed', { type: 'recipe', id: rcpId }, undefined, {
      error: result.error,
      message: result.message,
    });
    throw new RecipeActionError(`Couldn’t read it again: ${result.message}`);
  }
  snapshotVersion(db, before.id, 'reparse', admin.id);
  writeParsedContent(db, before.id, result);
  if (before.status === 'failed') {
    db.prepare(`UPDATE discover_recipes SET status = 'needs_review' WHERE id = ?`).run(before.id);
  }
  const after = mustFind(db, rcpId);
  audit(db, admin, 'recipe.reparse', { type: 'recipe', id: rcpId }, contentOf(before), contentOf(after));
  return after;
}

/**
 * Merge a duplicate into another recipe: its links, saves, collection places and save count move
 * to the target; the duplicate points at the target (merged_into) and is hidden.
 */
export function mergeRecipe(db: Db, admin: Admin, rcpId: string, targetRcpId: string): RecipeRow {
  const from = mustFind(db, rcpId);
  const to = mustFind(db, targetRcpId.trim());
  if (from.id === to.id) throw new RecipeActionError('A recipe can’t be merged into itself');
  if (from.merged_into) throw new RecipeActionError(`${rcpId} was already merged into another recipe`);
  if (to.merged_into)
    throw new RecipeActionError(`${targetRcpId} was itself merged away; merge into the recipe it points to`);
  db.transaction(() => {
    db.prepare('UPDATE import_links SET recipe_id = ? WHERE recipe_id = ?').run(to.id, from.id);
    db.prepare(
      `INSERT INTO recipe_saves (recipe_id, day, link_key, saved_from, count)
       SELECT ?, day, link_key, saved_from, count FROM recipe_saves WHERE recipe_id = ?
       ON CONFLICT (recipe_id, day, link_key, saved_from) DO UPDATE SET count = count + excluded.count`,
    ).run(to.id, from.id);
    db.prepare('DELETE FROM recipe_saves WHERE recipe_id = ?').run(from.id);
    // Collections holding both keep the target where it was; otherwise the target takes the duplicate's place.
    db.prepare('UPDATE OR IGNORE edit_recipes SET recipe_id = ? WHERE recipe_id = ?').run(to.id, from.id);
    db.prepare('DELETE FROM edit_recipes WHERE recipe_id = ?').run(from.id);
    db.prepare('UPDATE discover_recipes SET save_count = save_count + ?, updated_at = ? WHERE id = ?').run(
      from.save_count,
      nowIso(),
      to.id,
    );
    db.prepare(
      `UPDATE discover_recipes SET merged_into = ?, status = 'hidden', save_count = 0, updated_at = ? WHERE id = ?`,
    ).run(to.id, nowIso(), from.id);
  })();
  audit(db, admin, 'recipe.merge', { type: 'recipe', id: rcpId }, { rcp_id: rcpId }, { merged_into: targetRcpId });
  audit(db, admin, 'recipe.merged_in', { type: 'recipe', id: targetRcpId }, undefined, { from: rcpId });
  return mustFind(db, targetRcpId);
}

/** JSON shape of a recipe for the API. */
export function recipeJson(d: RecipeDetail) {
  const r = d.row;
  return {
    rcpId: r.rcp_id,
    title: r.title,
    creator: d.creator,
    platform: r.platform,
    sourceUrl: r.source_url,
    image: d.image,
    status: r.status,
    discoverEligible: r.discover_eligible === 1,
    createdVia: r.created_via,
    version: r.version,
    servings: r.servings,
    totalMinutes: r.total_minutes,
    ingredients: d.ingredients,
    steps: d.steps,
    nutrition: d.nutrition,
    saves: d.saves,
    savesLast30Days: d.spark,
    inMealPlans: d.inMealPlans,
    cooked: d.cooked,
    links: d.links,
    versions: d.versions,
    openClaim: d.openClaim,
    mergedInto: d.mergedInto,
    reports: d.reports.map((r) => ({ reason: r.reason, note: r.note, at: r.created_at })),
    parsedAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
