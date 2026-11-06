import { randomUUID } from 'node:crypto';

import { coverRoute } from '../covers';
import { nowIso, type Db } from '../db';

import { collectionStats, orderedEdits, rankMode, SCORE } from './collections-rank';

/** What the admin works with on A5: collections (the Edits) and the recipes inside them. */

export type CollectionStatus = 'draft' | 'scheduled' | 'live';

export type CollectionRow = {
  id: string;
  number: number;
  title: string;
  blurb: string;
  slug: string;
  status: CollectionStatus;
  publish_at: string | null;
  published_at: string;
  manual_rank: number | null;
  score: number | null;
};

export type ItemRow = {
  recipe_id: string;
  rcp_id: string | null;
  title: string;
  author: string | null;
  status: string;
  image: string | null;
  position: number;
  saves: number;
};

export type CollectionView = CollectionRow & {
  views: number;
  saves: number;
  liveScore: number | null;
  recipeCount: number;
  dropped: number;
  cover: string[];
};

const imageOf = (r: { id: string; cover_mime: string | null; image_url: string | null }) =>
  r.cover_mime ? coverRoute(r.id) : r.image_url;

const slugOf = (r: { slug: string | null; number: number }) => r.slug || `edit${r.number}`;

export function getCollection(db: Db, id: string): CollectionRow | null {
  const r = db.prepare('SELECT * FROM edits WHERE id = ?').get(id) as (CollectionRow & { slug: string | null }) | undefined;
  return r ? { ...r, slug: slugOf(r) } : null;
}

/** Recipes in a collection in order. `all` keeps hidden/removed ones (to count them); else live only. */
export function collectionItems(db: Db, id: string, all = false): ItemRow[] {
  const rows = db
    .prepare(
      `SELECT r.id AS recipe_id, r.rcp_id, r.title, coalesce(r.credit_name, r.author) AS author, r.status,
         r.cover_mime, r.image_url, e.position,
         (SELECT coalesce(sum(count), 0) FROM recipe_saves s WHERE s.recipe_id = r.id AND s.saved_from = 'discover:' || e.edit_id) AS saves
       FROM edit_recipes e JOIN discover_recipes r ON r.id = e.recipe_id
       WHERE e.edit_id = ? ${all ? '' : `AND r.status = 'live'`} ORDER BY e.position`,
    )
    .all(id) as (Omit<ItemRow, 'image'> & { cover_mime: string | null; image_url: string | null })[];
  return rows.map(({ cover_mime, image_url, ...r }) => ({
    ...r,
    image: imageOf({ id: r.recipe_id, cover_mime, image_url }),
  }));
}

/** Every collection, in the Discover order of the current mode, with its 7-day numbers. */
export function listCollections(db: Db, now = Date.now()): CollectionView[] {
  return orderedEdits(db, { now }).flatMap((id) => {
    const c = getCollection(db, id);
    if (!c) return [];
    const items = collectionItems(db, id, true);
    const live = items.filter((i) => i.status === 'live');
    const stats = collectionStats(db, id, now);
    return [
      {
        ...c,
        views: stats.views,
        saves: stats.saves,
        liveScore: stats.score,
        recipeCount: live.length,
        dropped: items.length - live.length,
        cover: live.flatMap((i) => (i.image ? [i.image] : [])).slice(0, 3),
      },
    ];
  });
}

export function createCollection(db: Db, title = 'Untitled collection'): string {
  const id = randomUUID();
  const next = (db.prepare('SELECT coalesce(max(number), 0) + 1 AS n FROM edits').get() as { n: number }).n;
  db.prepare(
    `INSERT INTO edits (id, number, title, blurb, published_at, slug, status) VALUES (?, ?, ?, '', ?, ?, 'draft')`,
  ).run(id, next, title, nowIso(), `edit${next}`);
  return id;
}

export type CollectionPatch = {
  title?: string;
  blurb?: string;
  slug?: string;
  status?: CollectionStatus;
  publish_at?: string | null;
};

/** Saves the editor's fields. Scheduling needs a time; going live stamps "live since". Returns an error message or null. */
export function updateCollection(db: Db, id: string, patch: CollectionPatch): string | null {
  const c = getCollection(db, id);
  if (!c) return 'No such collection';
  const title = patch.title?.trim() ?? c.title;
  if (title.length < 3) return 'The title needs at least 3 characters';
  const slug = (patch.slug?.trim() || c.slug).toLowerCase();
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) return 'The slug takes lower-case letters, digits and dashes';
  if (db.prepare('SELECT 1 FROM edits WHERE slug = ? AND id != ?').get(slug, id)) return `discover/${slug} is taken`;
  const status = patch.status ?? c.status;
  const publishAt = patch.publish_at === undefined ? c.publish_at : patch.publish_at;
  if (status === 'scheduled' && !publishAt) return 'Pick when it goes live';
  if (status === 'scheduled' && publishAt && Number.isNaN(Date.parse(publishAt))) return 'That time doesn’t read as a date';
  const goingLive = status === 'live' && c.status !== 'live';
  db.prepare(
    `UPDATE edits SET title = ?, blurb = ?, slug = ?, status = ?, publish_at = ?, published_at = ? WHERE id = ?`,
  ).run(
    title,
    patch.blurb?.trim() ?? c.blurb,
    slug,
    status,
    status === 'scheduled' && publishAt ? new Date(publishAt).toISOString() : status === 'draft' ? null : c.publish_at,
    goingLive ? nowIso() : c.published_at,
    id,
  );
  return null;
}

/** Recipes that may go into a collection: live and marked Discover-eligible. */
const ADDABLE = `status = 'live' AND discover_eligible = 1`;

/** Puts these recipes in, in this order (by rcp_id or internal id); refuses ones that can't be shown. */
export function setItems(db: Db, id: string, refs: string[]): string | null {
  const ids: string[] = [];
  for (const ref of refs) {
    const r = db.prepare(`SELECT id FROM discover_recipes WHERE (rcp_id = ? OR id = ?) AND ${ADDABLE}`).get(ref, ref) as
      | { id: string }
      | undefined;
    if (!r) return `${ref} isn’t a live, Discover-eligible recipe`;
    if (!ids.includes(r.id)) ids.push(r.id);
  }
  db.transaction(() => {
    db.prepare('DELETE FROM edit_recipes WHERE edit_id = ?').run(id);
    const add = db.prepare('INSERT INTO edit_recipes (edit_id, recipe_id, position) VALUES (?, ?, ?)');
    ids.forEach((rid, i) => add.run(id, rid, i));
  })();
  return null;
}

export function addItem(db: Db, id: string, ref: string): string | null {
  const current = collectionItems(db, id, true).map((i) => i.recipe_id);
  return setItems(db, id, [...current.filter((rid) => isAddable(db, rid)), ref]);
}

const isAddable = (db: Db, recipeId: string) => !!db.prepare(`SELECT 1 FROM discover_recipes WHERE id = ? AND ${ADDABLE}`).get(recipeId);

export function removeItem(db: Db, id: string, recipeId: string) {
  db.prepare('DELETE FROM edit_recipes WHERE edit_id = ? AND recipe_id = ?').run(id, recipeId);
  renumber(db, id);
}

export function moveItem(db: Db, id: string, recipeId: string, dir: -1 | 1) {
  const ids = collectionItems(db, id, true).map((i) => i.recipe_id);
  const i = ids.indexOf(recipeId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  const set = db.prepare('UPDATE edit_recipes SET position = ? WHERE edit_id = ? AND recipe_id = ?');
  db.transaction(() => ids.forEach((rid, k) => set.run(k, id, rid)))();
}

function renumber(db: Db, id: string) {
  const ids = collectionItems(db, id, true).map((i) => i.recipe_id);
  const set = db.prepare('UPDATE edit_recipes SET position = ? WHERE edit_id = ? AND recipe_id = ?');
  db.transaction(() => ids.forEach((rid, k) => set.run(k, id, rid)))();
}

export type Candidate = { id: string; rcp_id: string | null; title: string; author: string | null; image: string | null; saves: number };

/**
 * Recipes to add: by title, rcp_id or creator when `q` is given, otherwise the live,
 * eligible ones saved most this week. Ones already in the collection are left out.
 */
export function candidates(db: Db, id: string, q: string, limit = 8, now = Date.now()): Candidate[] {
  const since = new Date(now - SCORE.DAYS * 86_400_000).toISOString().slice(0, 10);
  const like = `%${q.trim().toLowerCase()}%`;
  const rows = db
    .prepare(
      `SELECT r.id, r.rcp_id, r.title, coalesce(r.credit_name, r.author) AS author, r.cover_mime, r.image_url,
         (SELECT coalesce(sum(count), 0) FROM recipe_saves s WHERE s.recipe_id = r.id AND s.day >= ?) AS saves
       FROM discover_recipes r
       WHERE r.status = 'live' AND r.discover_eligible = 1
         AND r.id NOT IN (SELECT recipe_id FROM edit_recipes WHERE edit_id = ?)
         ${q.trim() ? `AND (lower(r.title) LIKE ? OR lower(coalesce(r.rcp_id, '')) LIKE ? OR lower(coalesce(r.credit_name, r.author, '')) LIKE ?)` : ''}
       ORDER BY saves DESC, r.save_count DESC LIMIT ?`,
    )
    .all(...(q.trim() ? [since, id, like, like, like, limit] : [since, id, limit])) as (Omit<Candidate, 'image'> & {
    cover_mime: string | null;
    image_url: string | null;
  })[];
  return rows.map(({ cover_mime, image_url, ...r }) => ({ ...r, image: imageOf({ id: r.id, cover_mime, image_url }) }));
}

export { rankMode };
