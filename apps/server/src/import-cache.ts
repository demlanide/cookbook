import {
  parseRecipeUrl,
  type ImportResponse,
  type Ingredient,
  type Nutrition,
  type SourcePlatform,
  type Step,
} from '@dinnershelf/shared';

import { nowIso, type Db } from './db';
import type { ImportDeps } from './import/pipeline';

/**
 * Recipes read from a public link are kept (see recordImport), so the next person who brings the
 * same post gets it at once instead of waiting for the video to be read again. A post reaches us
 * under many links, so each is reduced to a key, and every link we've seen points at the recipe.
 */

/**
 * One key per post however it was shared: "instagram:C9x…" for /reel/ and /p/, "tiktok:7351…"
 * with or without the handle, "youtube:dQw…" for watch, shorts and youtu.be. Other pages: host,
 * path and the query without tracking. Null when it isn't a link.
 */
export function linkKey(input: string): string | null {
  let url: URL;
  try {
    url = parseRecipeUrl(input);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|mobile)\./, '');
  const path = url.pathname.replace(/\/+$/, '');
  if (host === 'instagram.com') {
    const id = path.match(/\/(?:reels?|p|tv)\/([\w-]+)/)?.[1];
    if (id) return `instagram:${id}`;
  }
  if (host === 'tiktok.com') {
    const id = path.match(/\/(?:video|photo|v)\/(\d+)/)?.[1];
    if (id) return `tiktok:${id}`;
  }
  if (host === 'youtube.com' || host === 'youtu.be') {
    const id =
      host === 'youtu.be'
        ? path.slice(1)
        : (url.searchParams.get('v') ?? path.match(/\/(?:shorts|live|embed)\/([\w-]+)/)?.[1]);
    if (id && /^[\w-]{6,20}$/.test(id)) return `youtube:${id}`;
  }
  return `${host}${path}${url.search}`;
}

/** The kept recipe a link leads to, whatever its status; null when the post is new to us. */
export function keptFor(db: Db, input: string): { id: string; status: string } | null {
  const key = linkKey(input);
  if (!key) return null;
  return (
    (db
      .prepare(
        `SELECT r.id, r.status FROM import_links l JOIN discover_recipes r ON r.id = l.recipe_id WHERE l.key = ?`,
      )
      .get(key) as { id: string; status: string } | undefined) ?? null
  );
}

/** What a phone keeps to follow a shared recipe: its public id and version. */
export function sharedOf(db: Db, id: string): { rcpId: string; version: number } | undefined {
  const row = db.prepare('SELECT rcp_id, version FROM discover_recipes WHERE id = ?').get(id) as
    { rcp_id: string | null; version: number } | undefined;
  return row?.rcp_id ? { rcpId: row.rcp_id, version: row.version } : undefined;
}

/** Points these links at a kept recipe. */
export function rememberLinks(db: Db, links: string[], recipeId: string) {
  const insert = db.prepare(
    `INSERT INTO import_links (key, recipe_id, created_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET recipe_id = excluded.recipe_id`,
  );
  const at = nowIso();
  for (const link of links) {
    const key = linkKey(link);
    if (key) insert.run(key, recipeId, at);
  }
}

/** Recipes kept before links were remembered get their own link as a key. */
export function backfillLinks(db: Db) {
  const rows = db
    .prepare(
      `SELECT id, source_url FROM discover_recipes r WHERE NOT EXISTS (SELECT 1 FROM import_links l WHERE l.recipe_id = r.id)`,
    )
    .all() as { id: string; source_url: string }[];
  for (const r of rows) rememberLinks(db, [r.source_url], r.id);
}

type KeptRow = {
  id: string;
  source_url: string;
  recipe_url: string | null;
  platform: SourcePlatform;
  author: string | null;
  credit_name: string | null;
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
};

/**
 * The kept recipe for this link, as an import answer. Not one its creator asked to have removed:
 * that link is read afresh, as if we'd never seen it. `coverUrl` turns a kept cover into a link.
 */
export function knownImport(
  db: Db,
  input: string,
  coverUrl: (id: string) => string,
): { id: string; response: ImportResponse } | null {
  const key = linkKey(input);
  if (!key) return null;
  const r = db
    .prepare(
      `SELECT r.* FROM import_links l JOIN discover_recipes r ON r.id = l.recipe_id
       WHERE l.key = ? AND r.status != 'removed'`,
    )
    .get(key) as KeptRow | undefined;
  if (!r) return null;
  // Kept before every ingredient got an amount: read it again rather than hand out blanks.
  const ingredients = JSON.parse(r.ingredients) as Ingredient[];
  if (ingredients.some((i) => i.quantity === null && i.unit.trim().toLowerCase() !== 'to taste')) return null;
  const response: ImportResponse = {
    ok: true,
    via: 'known',
    draft: {
      title: r.title,
      // A creator's credit correction carries over to everyone's copy from now on.
      source: {
        platform: r.platform,
        url: r.source_url,
        author: r.credit_name ?? r.author,
        ...(r.recipe_url ? { recipeUrl: r.recipe_url } : {}),
      },
      totalMinutes: r.total_minutes,
      servings: r.servings,
      ingredients,
      steps: JSON.parse(r.steps) as Step[],
      nutrition: r.nutrition ? (JSON.parse(r.nutrition) as Nutrition) : null,
    },
    thumbnailUrl: r.cover_mime ? coverUrl(r.id) : r.image_url,
    stats: { viewCount: r.view_count, postedAt: r.posted_at },
  };
  return { id: r.id, response };
}

/**
 * The import steps, plus: a page someone already brought (a creator's recipe site) is handed back
 * as kept instead of going to the AI again when a video's caption links to it.
 */
export function withKnownPages(db: Db, deps: ImportDeps): ImportDeps {
  return {
    ...deps,
    knownPage: (url) => {
      const kept = knownImport(db, url.href, () => '');
      if (!kept?.response.ok) return null;
      const { source: _source, ...parts } = kept.response.draft;
      return { parts, imageUrl: kept.response.thumbnailUrl || null };
    },
  };
}
