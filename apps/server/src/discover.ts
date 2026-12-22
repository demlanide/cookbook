import { randomInt, randomUUID } from 'node:crypto';

import {
  DISCOVER_CATEGORIES,
  byCompleteness,
  commonIngredients,
  ALLERGENS,
  DIETS,
  findConflicts,
  matchIngredients,
  mealTypesOf,
  type CreatorRequestAction,
  type DiscoverCard,
  type DiscoverCategory,
  type DiscoverCreator,
  type DiscoverHome,
  type DiscoverRecipe,
  type DiscoverSort,
  type DietaryPrefs,
  type EditDetail,
  type EditSummary,
  type ImportResponse,
  type Ingredient,
  type Nutrition,
  type PlanSlot,
  type SourcePlatform,
  type Step,
} from '@dinnershelf/shared';

import { audit } from './admin/audit';
import { orderedEdits } from './admin/collections-rank';
import { newRcpId, snapshotVersion } from './admin/rcp';
import { coverRoute } from './covers';
import { linkKey } from './import-cache';
import { nowIso, type Db } from './db';

export type Row = {
  id: string;
  source_url: string;
  platform: SourcePlatform;
  author: string | null;
  title: string;
  servings: number;
  total_minutes: number | null;
  ingredients: string;
  steps: string;
  nutrition: string | null;
  image_url: string | null;
  cover_mime: string | null;
  view_count: number | null;
  posted_at: string | null;
  status: 'pending' | 'live' | 'removed';
  credit_name: string | null;
  credit_url: string | null;
  verified: number;
  save_count: number;
  created_at: string;
};

/** Who the recipe is credited to: a correction from the creator wins over what the post said. */
const creatorOf = (r: Row) => r.credit_name ?? r.author;
const creatorKey = (platform: string, handle: string) => `${platform}:${handle.toLowerCase()}`;
/** Our kept copy of the cover when there is one (a server-relative link), else the post's. */
const imageOf = (r: Row) => (r.cover_mime ? coverRoute(r.id) : r.image_url);

function card(r: Row): DiscoverCard {
  const n = r.nutrition ? (JSON.parse(r.nutrition) as Nutrition) : null;
  return {
    id: r.id,
    title: r.title,
    creator: creatorOf(r),
    platform: r.platform,
    sourceUrl: r.source_url,
    imageUrl: imageOf(r),
    totalMinutes: r.total_minutes,
    kcal: n ? Math.round(n.kcal) : null,
    protein: n ? Math.round(n.protein) : null,
    viewCount: r.view_count,
    saveCount: r.save_count,
  };
}

/** The cook's diet and allergies, sent by the app; null shows everything. */
export type Prefs = DietaryPrefs | null;

const ingredientsOf = (r: Row) => JSON.parse(r.ingredients) as Ingredient[];
const fits = (prefs: Prefs) => (r: Row) => !prefs || findConflicts(ingredientsOf(r), prefs).length === 0;

/** "diets=vegan,halal&allergies=dairy": unknown names are ignored; nothing picked → null. */
export function prefsFrom(query: { diets?: string; allergies?: string }): Prefs {
  const pick = <T extends string>(raw: string | undefined, known: readonly T[]) =>
    (raw ?? '').split(',').map((x) => x.trim()).filter((x): x is T => (known as readonly string[]).includes(x));
  const diets = pick(query.diets, DIETS);
  const allergies = pick(query.allergies, ALLERGENS);
  return diets.length || allergies.length ? { diets, allergies } : null;
}

/**
 * Keeps what the server read from a public link, so Discover never relies on the phone's copy.
 * A recipe the creator had removed stays removed. Returns the kept recipe's id.
 */
export function recordImport(db: Db, result: ImportResponse): string | null {
  if (!result.ok || !result.draft.source.url) return null;
  const d = result.draft;
  const at = nowIso();
  if (d.source.url && d.source.recipeUrl) adoptSitePage(db, d.source.url, d.source.platform, d.source.author, d.source.recipeUrl);
  db.prepare(
    `INSERT INTO discover_recipes (id, rcp_id, source_url, platform, author, title, servings, total_minutes, ingredients,
       steps, nutrition, image_url, view_count, posted_at, created_at, updated_at, recipe_url)
     VALUES (@id, @rcp, @url, @platform, @author, @title, @servings, @minutes, @ingredients, @steps, @nutrition, @image,
       @views, @posted, @at, @at, @recipeUrl)
     ON CONFLICT (source_url) DO UPDATE SET
       recipe_url = coalesce(excluded.recipe_url, recipe_url),
       title = excluded.title,
       servings = excluded.servings,
       total_minutes = excluded.total_minutes,
       ingredients = excluded.ingredients,
       steps = excluded.steps,
       nutrition = excluded.nutrition,
       view_count = coalesce(excluded.view_count, view_count),
       image_url = coalesce(excluded.image_url, image_url),
       updated_at = excluded.updated_at`,
  ).run({
    id: randomUUID(),
    rcp: newRcpId(db),
    url: d.source.url,
    platform: d.source.platform,
    author: d.source.author,
    title: d.title,
    servings: d.servings,
    minutes: d.totalMinutes,
    ingredients: JSON.stringify(d.ingredients),
    steps: JSON.stringify(d.steps),
    nutrition: d.nutrition ? JSON.stringify(d.nutrition) : null,
    image: result.thumbnailUrl,
    views: result.stats?.viewCount ?? null,
    posted: result.stats?.postedAt ?? null,
    at,
    recipeUrl: d.source.recipeUrl ?? null,
  });
  const row = db.prepare('SELECT id FROM discover_recipes WHERE source_url = ?').get(d.source.url) as { id: string };
  return row.id;
}

/**
 * The site's page was kept on its own before, and now a video that links to it came in: that one
 * recipe becomes the video's, with the page as where the full recipe lives. One recipe, not two.
 */
function adoptSitePage(db: Db, postUrl: string, platform: SourcePlatform, author: string | null, pageUrl: string) {
  const pageKey = linkKey(pageUrl);
  if (!pageKey || db.prepare('SELECT 1 FROM discover_recipes WHERE source_url = ?').get(postUrl)) return;
  const kept = db
    .prepare(`SELECT r.id, r.source_url FROM import_links l JOIN discover_recipes r ON r.id = l.recipe_id WHERE l.key = ?`)
    .get(pageKey) as { id: string; source_url: string } | undefined;
  if (!kept || linkKey(kept.source_url) !== pageKey) return;
  db.prepare(
    `UPDATE discover_recipes SET source_url = ?, platform = ?, author = ?, recipe_url = ?, updated_at = ? WHERE id = ?`,
  ).run(postUrl, platform, author, pageUrl, nowIso(), kept.id);
}

/** Someone saved a recipe they imported: it goes live in Discover. Returns its Discover id. */
export function publishImport(db: Db, sourceUrl: string): string | null {
  const row = db.prepare('SELECT id, status FROM discover_recipes WHERE source_url = ?').get(sourceUrl) as
    { id: string; status: string } | undefined;
  if (!row || row.status === 'removed') return null;
  // A first save puts a freshly read recipe live; one under review, hidden or failed stays so.
  db.prepare(
    `UPDATE discover_recipes SET status = CASE WHEN status = 'pending' THEN 'live' ELSE status END,
       save_count = save_count + 1, updated_at = ? WHERE id = ?`,
  ).run(nowIso(), row.id);
  recordSave(db, row.id, 'share');
  return row.id;
}

/** Someone saved a recipe from Discover into their library; `from` is "discover" or "discover:<collection id>". */
export function countSave(db: Db, id: string, from = 'discover') {
  const res = db
    .prepare(`UPDATE discover_recipes SET save_count = save_count + 1 WHERE id = ? AND status = 'live'`)
    .run(id);
  if (res.changes) recordSave(db, id, from);
}

/** One more save today, by where it came from (A3's sparkline, A5's saves per collection). */
export function recordSave(db: Db, recipeId: string, savedFrom: string, linkKey = '') {
  db.prepare(
    `INSERT INTO recipe_saves (recipe_id, day, link_key, saved_from, count) VALUES (?, ?, ?, ?, 1)
     ON CONFLICT (recipe_id, day, link_key, saved_from) DO UPDATE SET count = count + 1`,
  ).run(recipeId, nowIso().slice(0, 10), linkKey, savedFrom);
}

function liveRows(db: Db): Row[] {
  return db.prepare(`SELECT * FROM discover_recipes WHERE status = 'live'`).all() as Row[];
}

/** Popular now: views and saves count, older posts fade. */
function score(r: Row, now: number): number {
  const age = (now - Date.parse(r.posted_at ?? r.created_at)) / 86_400_000;
  return Math.log10((r.view_count ?? 0) + 1) + 2 * Math.log2(r.save_count + 1) - Math.max(0, age) / 30;
}

const nutritionOf = (r: Row) => (r.nutrition ? (JSON.parse(r.nutrition) as Nutrition) : null);

const CATEGORY_TEST: Record<DiscoverCategory, (r: Row) => boolean> = {
  trending: () => true,
  quick: (r) => r.total_minutes !== null && r.total_minutes <= 30,
  high_protein: (r) => {
    const n = nutritionOf(r);
    return !!n && (n.protein >= 30 || (n.kcal > 0 && (n.protein * 4) / n.kcal >= 0.3));
  },
  light: (r) => {
    const n = nutritionOf(r);
    return !!n && n.kcal < 500;
  },
  vegetarian: (r) =>
    findConflicts(JSON.parse(r.ingredients) as Ingredient[], { diets: ['vegetarian'], allergies: [] }).length === 0,
  air_fryer: (r) => /air[- ]?fr(y|ie)/i.test(`${r.title} ${r.steps}`),
};

export type ListQuery = {
  /** The cook's diet and allergies: clashing recipes are left out. */
  prefs?: Prefs;
  category?: DiscoverCategory;
  /** Only recipes that suit this meal, for "Plan my week". */
  meal?: PlanSlot;
  sort?: DiscoverSort;
  q?: string;
  /** Creator key from DiscoverCreator.key. */
  creator?: string;
  /** "Use what I have": ingredients at hand. Recipes using none of them are left out. */
  have?: string[];
  limit?: number;
  offset?: number;
};

/**
 * Keeps the ranked order but stops one prolific creator from filling the feed: a creator shows up
 * at most once in any `gap` cards in a row, as long as someone else is left to take the slot.
 */
export function spreadCreators<T extends Row>(rows: T[], gap = 3): T[] {
  const left = [...rows];
  const out: T[] = [];
  const keyOf = (r: T) => (creatorOf(r) ?? r.id).toLowerCase();
  while (left.length) {
    const recent = new Set(out.slice(-(gap - 1)).map(keyOf));
    const i = left.findIndex((r) => !recent.has(keyOf(r)));
    out.push(left.splice(i === -1 ? 0 : i, 1)[0]);
  }
  return out;
}

export function listDiscover(db: Db, query: ListQuery, now = Date.now()): { total: number; items: DiscoverCard[] } {
  // Every word has to be there, in any order: "chicken rice" finds "Rice with chicken".
  const words = (query.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  let rows = liveRows(db).filter(fits(query.prefs ?? null)).filter(CATEGORY_TEST[query.category ?? 'trending']);
  if (query.meal) {
    const meal = query.meal;
    rows = rows.filter((r) => mealTypesOf(r.title, nutritionOf(r)?.kcal ?? null).includes(meal));
  }
  if (query.creator) rows = rows.filter((r) => creatorOf(r) && creatorKey(r.platform, creatorOf(r)!) === query.creator);
  if (words.length) {
    rows = rows.filter((r) => {
      const text = [r.title, creatorOf(r) ?? '', ...(JSON.parse(r.ingredients) as Ingredient[]).map((i) => i.name)]
        .join(' ')
        .toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }
  if (query.have?.length) {
    const have = query.have;
    const matched = rows.flatMap((r) => {
      const m = matchIngredients(
        (JSON.parse(r.ingredients) as Ingredient[]).map((i) => i.name),
        have,
      );
      return m ? [{ r, m }] : [];
    });
    matched.sort((a, b) => byCompleteness(a.m, b.m) || score(b.r, now) - score(a.r, now));
    const offset = query.offset ?? 0;
    return {
      total: matched.length,
      items: matched.slice(offset, offset + (query.limit ?? 40)).map(({ r, m }) => ({ ...card(r), match: m })),
    };
  }
  const sort = query.sort ?? 'views';
  rows.sort((a, b) =>
    sort === 'saves'
      ? b.save_count - a.save_count
      : sort === 'quickest'
        ? (a.total_minutes ?? 999) - (b.total_minutes ?? 999)
        : score(b, now) - score(a, now),
  );
  if (sort === 'views') rows = spreadCreators(rows);
  const offset = query.offset ?? 0;
  return { total: rows.length, items: rows.slice(offset, offset + (query.limit ?? 40)).map(card) };
}

/** Ingredients to offer as chips in "Use what I have": the ones Discover's recipes use most. */
export function discoverIngredients(db: Db): string[] {
  return commonIngredients(
    liveRows(db).map((r) => (JSON.parse(r.ingredients) as Ingredient[]).map((i) => i.name)),
    14,
  );
}

export function categoryCounts(db: Db, prefs: Prefs = null): Record<DiscoverCategory, number> {
  const rows = liveRows(db).filter(fits(prefs));
  return Object.fromEntries(DISCOVER_CATEGORIES.map((c) => [c, rows.filter(CATEGORY_TEST[c]).length])) as Record<
    DiscoverCategory,
    number
  >;
}

export function discoverHome(db: Db, userId: string | null, now = Date.now(), prefs: Prefs = null): DiscoverHome {
  // Edits stay whole (they mark clashes inside); the rest of the page only shows what fits.
  const rows = liveRows(db).filter(fits(prefs));
  const ranked = spreadCreators([...rows].sort((a, b) => score(b, now) - score(a, now)));
  const following = userId ? followedKeys(db, userId) : new Set<string>();
  const byCreator = new Map<string, DiscoverCreator>();
  for (const r of rows) {
    const handle = creatorOf(r);
    // Social handles only; websites are credited but not "followed".
    if (!handle?.startsWith('@')) continue;
    const key = creatorKey(r.platform, handle);
    const c = byCreator.get(key) ?? {
      key,
      handle,
      platform: r.platform,
      recipeCount: 0,
      following: following.has(key),
    };
    c.recipeCount++;
    byCreator.set(key, c);
  }
  const creators = [...byCreator.values()].sort(
    (a, b) => Number(b.following) - Number(a.following) || b.recipeCount - a.recipeCount,
  );
  return {
    // All live Edits: the app shows them as a carousel at the top.
    edits: listEdits(db).slice(0, 20),
    trending: ranked.slice(0, 10).map(card),
    quick: ranked.filter(CATEGORY_TEST.quick).slice(0, 4).map(card),
    creators: creators.slice(0, 10),
    categoryCounts: categoryCounts(db, prefs),
  };
}

export function getDiscoverRecipe(db: Db, id: string): DiscoverRecipe | null {
  const r = db.prepare(`SELECT * FROM discover_recipes WHERE id = ? AND status = 'live'`).get(id) as Row | undefined;
  if (!r) return null;
  const handle = creatorOf(r);
  const same = handle
    ? (db
        .prepare(
          `SELECT * FROM discover_recipes WHERE status = 'live' AND platform = ? AND lower(coalesce(credit_name, author)) = ?`,
        )
        .all(r.platform, handle.toLowerCase()) as Row[])
    : [r];
  return {
    ...card(r),
    servings: r.servings,
    ingredients: JSON.parse(r.ingredients) as Ingredient[],
    steps: JSON.parse(r.steps) as Step[],
    nutrition: nutritionOf(r),
    postedAt: r.posted_at,
    creditUrl: r.credit_url ?? r.source_url,
    recipeUrl: (r as Row & { recipe_url?: string | null }).recipe_url ?? null,
    verified: r.verified === 1,
    creatorRecipeCount: same.length,
    // Saved copies follow the shared recipe (fixes, credit changes) by this id.
    rcpId: (r as Row & { rcp_id?: string | null }).rcp_id ?? undefined,
    version: (r as Row & { version?: number | null }).version ?? 1,
    moreFromCreator: same
      .filter((x) => x.id !== r.id)
      .sort((a, b) => b.save_count - a.save_count)
      .slice(0, 6)
      .map(card),
  };
}

// ---------- Follows ----------

function followedKeys(db: Db, userId: string): Set<string> {
  const rows = db.prepare('SELECT creator FROM follows WHERE user_id = ?').all(userId) as { creator: string }[];
  return new Set(rows.map((r) => r.creator));
}

export function setFollow(db: Db, userId: string, creator: string, on: boolean) {
  if (on) {
    db.prepare('INSERT OR IGNORE INTO follows (user_id, creator, created_at) VALUES (?, ?, ?)').run(
      userId,
      creator,
      nowIso(),
    );
  } else {
    db.prepare('DELETE FROM follows WHERE user_id = ? AND creator = ?').run(userId, creator);
  }
}

// ---------- Creators ----------

/**
 * Records "Is this your recipe?". The code is sent to the credited account by DM by hand,
 * and the request is applied once the creator confirms it (see the admin routes).
 */
export function createCreatorRequest(
  db: Db,
  input: {
    recipeId: string;
    action: CreatorRequestAction;
    creditTo: string | null;
    email: string;
    message?: string | null;
    source?: 'app' | 'web' | 'email';
  },
): { id: string; code: string } | null {
  const exists = db.prepare(`SELECT 1 FROM discover_recipes WHERE id = ? AND status = 'live'`).get(input.recipeId);
  if (!exists) return null;
  const id = randomUUID();
  // The creator puts this in their bio or sends it by DM from the credited account (A6 verification).
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const code = `DS-${Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('')}`;
  const at = nowIso();
  db.prepare(
    `INSERT INTO creator_requests (id, recipe_id, action, credit_to, email, code, message, source, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)`,
  ).run(
    id,
    input.recipeId,
    input.action,
    input.creditTo,
    input.email,
    code,
    input.message ?? null,
    input.source ?? 'app',
    at,
    at,
  );
  db.prepare(`INSERT INTO claim_events (claim_id, at, action, note) VALUES (?, ?, 'received', ?)`).run(
    id,
    at,
    input.source === 'web' ? 'web form' : input.source === 'email' ? 'email' : 'the “Is this your recipe?” form',
  );
  return { id, code };
}

export function listCreatorRequests(db: Db) {
  return db
    .prepare(
      `SELECT q.*, r.title, r.platform, coalesce(r.credit_name, r.author) AS credited, r.source_url
       FROM creator_requests q JOIN discover_recipes r ON r.id = q.recipe_id
       WHERE q.status IN ('new', 'in_review') ORDER BY q.created_at`,
    )
    .all();
}

/** Applies a confirmed request. Remove and claim cover every recipe credited to the same account. */
export function resolveCreatorRequest(db: Db, id: string, approve: boolean): boolean {
  const q = db.prepare(`SELECT * FROM creator_requests WHERE id = ? AND status IN ('new', 'in_review')`).get(id) as
    { recipe_id: string; action: CreatorRequestAction; credit_to: string | null } | undefined;
  if (!q) return false;
  db.transaction(() => {
    if (approve) {
      const at = nowIso();
      if (q.action === 'remove') {
        // A new version, so saved copies hear about it and turn into a "removed" note.
        snapshotVersion(db, q.recipe_id, 'Removed at the creator’s request', null);
        db.prepare(`UPDATE discover_recipes SET status = 'removed', updated_at = ? WHERE id = ?`).run(at, q.recipe_id);
      } else if (q.action === 'fix' && q.credit_to) {
        const isLink = /^https?:\/\//i.test(q.credit_to);
        db.prepare(
          `UPDATE discover_recipes SET ${isLink ? 'credit_url' : 'credit_name'} = ?, verified = 1, updated_at = ? WHERE id = ?`,
        ).run(q.credit_to.trim(), at, q.recipe_id);
      } else if (q.action === 'claim') {
        const r = db
          .prepare('SELECT platform, coalesce(credit_name, author) AS handle FROM discover_recipes WHERE id = ?')
          .get(q.recipe_id) as { platform: string; handle: string | null };
        db.prepare(
          `UPDATE discover_recipes SET verified = 1, updated_at = ?
           WHERE platform = ? AND lower(coalesce(credit_name, author)) = lower(?)`,
        ).run(at, r.platform, r.handle);
      }
    }
    const resolution = !approve
      ? 'rejected'
      : q.action === 'remove'
        ? 'removed'
        : q.action === 'fix'
          ? 'credited'
          : 'page_created';
    db.prepare(
      `UPDATE creator_requests SET status = 'resolved', resolution = ?, resolved_at = ?, updated_at = ? WHERE id = ?`,
    ).run(resolution, nowIso(), nowIso(), id);
  })();
  return true;
}

// ---------- The Edit ----------

/** Live collections, in the order the admin picked (manual or by score, A5); empty ones left out. */
export function listEdits(db: Db, now = Date.now()): EditSummary[] {
  const byId = new Map(
    (
      db.prepare(`SELECT * FROM edits WHERE status = 'live'`).all() as {
        id: string;
        number: number;
        title: string;
        blurb: string;
      }[]
    ).map((e) => [e.id, e]),
  );
  const edits = orderedEdits(db, { liveOnly: true, now }).flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  return edits
    .map((e) => {
      const rows = editRows(db, e.id);
      return {
        id: e.id,
        number: e.number,
        title: e.title,
        blurb: e.blurb,
        recipeCount: rows.length,
        creatorCount: new Set(rows.map((r) => creatorOf(r)).filter(Boolean)).size,
        imageUrl: (() => {
          const r = rows.find((x) => x.cover_mime || x.image_url);
          return r ? imageOf(r) : null;
        })(),
      };
    })
    .filter((e) => e.recipeCount > 0);
}

function editRows(db: Db, editId: string): Row[] {
  return db
    .prepare(
      `SELECT r.* FROM edit_recipes e JOIN discover_recipes r ON r.id = e.recipe_id
       WHERE e.edit_id = ? AND r.status = 'live' ORDER BY e.position`,
    )
    .all(editId) as Row[];
}

/** The whole Edit; with the cook's prefs, each clashing recipe says what clashes. */
export function getEdit(db: Db, id: string, prefs: Prefs = null): EditDetail | null {
  const summary = listEdits(db).find((e) => e.id === id);
  if (!summary) return null;
  const recipes = editRows(db, id).map((r) => {
    const c = card(r);
    const clash = prefs ? findConflicts(ingredientsOf(r), prefs) : [];
    const say = (x: (typeof clash)[number]) =>
      x.id === 'meat_and_dairy'
        ? 'Mixes meat and dairy'
        : x.kind === 'allergy'
          ? `Contains ${x.label.toLowerCase()}`
          : `Not ${x.label.toLowerCase()}`;
    return clash.length ? { ...c, conflicts: [...new Set(clash.map(say))] } : c;
  });
  return { ...summary, recipes };
}

export function createEdit(db: Db, input: { title: string; blurb: string; recipeIds: string[] }): string {
  const id = randomUUID();
  const next = (db.prepare('SELECT coalesce(max(number), 0) + 1 AS n FROM edits').get() as { n: number }).n;
  db.transaction(() => {
    db.prepare('INSERT INTO edits (id, number, title, blurb, published_at) VALUES (?, ?, ?, ?, ?)').run(
      id,
      next,
      input.title,
      input.blurb,
      nowIso(),
    );
    input.recipeIds.forEach((rid, i) =>
      db.prepare('INSERT OR IGNORE INTO edit_recipes (edit_id, recipe_id, position) VALUES (?, ?, ?)').run(id, rid, i),
    );
  })();
  return id;
}

// ---------- Reports (App Store guideline 1.2) ----------

export const REPORT_REASONS = ['offensive', 'spam', 'not_a_recipe', 'copyright', 'wrong_info', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** Different people reporting a recipe before it leaves Discover until someone looks. */
export const REPORTS_TO_HIDE = 3;
/** Reports one person (account, device or address) can send in a day. */
export const REPORTS_PER_DAY = 10;

/**
 * Anyone can report a Discover recipe. One open report per person and recipe (sending again is
 * fine and changes nothing). Once {@link REPORTS_TO_HIDE} different people report it, it leaves
 * Discover and waits in the admin's review queue.
 */
export function reportRecipe(
  db: Db,
  input: { recipeId: string; reason: ReportReason; note: string | null; subject: string },
  now = Date.now(),
): 'ok' | 'not_found' | 'too_many' {
  const recipe = db.prepare('SELECT id, rcp_id, status FROM discover_recipes WHERE id = ?').get(input.recipeId) as
    { id: string; rcp_id: string; status: string } | undefined;
  if (!recipe) return 'not_found';
  const already = db
    .prepare('SELECT 1 FROM discover_reports WHERE recipe_id = ? AND subject = ? AND resolved_at IS NULL')
    .get(recipe.id, input.subject);
  if (already) return 'ok';
  if (recipe.status !== 'live') return 'not_found';
  const today = (
    db
      .prepare('SELECT count(*) AS n FROM discover_reports WHERE subject = ? AND created_at >= ?')
      .get(input.subject, new Date(now - 86_400_000).toISOString()) as { n: number }
  ).n;
  if (today >= REPORTS_PER_DAY) return 'too_many';

  const at = new Date(now).toISOString();
  db.transaction(() => {
    db.prepare(
      'INSERT INTO discover_reports (id, recipe_id, reason, note, subject, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(randomUUID(), recipe.id, input.reason, input.note?.trim() || null, input.subject, at);
    const reporters = (
      db
        .prepare(
          'SELECT count(DISTINCT subject) AS n FROM discover_reports WHERE recipe_id = ? AND resolved_at IS NULL',
        )
        .get(recipe.id) as { n: number }
    ).n;
    if (reporters >= REPORTS_TO_HIDE) {
      db.prepare(
        `UPDATE discover_recipes SET status = 'needs_review', hidden_by_reports = status, updated_at = ? WHERE id = ?`,
      ).run(at, recipe.id);
      audit(
        db,
        null,
        'recipe.reported_out',
        { type: 'recipe', id: recipe.rcp_id },
        { status: 'live' },
        {
          status: 'needs_review',
          reporters,
        },
      );
      console.log(`discover: ${recipe.rcp_id} left Discover after ${reporters} reports`);
    }
  })();
  return 'ok';
}
