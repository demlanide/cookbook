import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';

import type { Ingredient, Nutrition, SharedRecipeUpdate, Step } from '@dinnershelf/shared';

import { userForToken } from '../auth';
import { nowIso, type Db } from '../db';
import { usageSubject } from '../plan';
import { bearer } from './account';

/** What the app reports, for the admin's recipe and collection stats (spec A3, A5). */
export const APP_EVENTS = [
  'meal_planned',
  'cook_finished',
  'recipe_saved',
  'discover_collection_view',
  'discover_plan_week',
] as const;

const Events = z.object({
  events: z
    .array(
      z.object({
        name: z.enum(APP_EVENTS),
        rcpId: z.string().max(40).nullish(),
        collectionId: z.string().max(80).nullish(),
        props: z.record(z.string(), z.union([z.string().max(200), z.number(), z.boolean()])).optional(),
        at: z.string().max(40).optional(),
      }),
    )
    .min(1)
    .max(50),
});

const Updates = z.object({
  have: z.array(z.object({ rcpId: z.string().max(40), version: z.number().int().min(0) })).max(2000),
});

export type RecipeUpdate = SharedRecipeUpdate;

type Row = {
  id: string;
  rcp_id: string;
  version: number;
  status: string;
  title: string;
  servings: number;
  total_minutes: number | null;
  ingredients: string;
  steps: string;
  nutrition: string | null;
  author: string | null;
  credit_name: string | null;
  source_url: string;
  merged_into: string | null;
};

/**
 * Events from the app (POST /v1/events) and, for phones that keep their own copies of shared
 * recipes, the versions newer than theirs (POST /v1/recipes/updates).
 */
export function appEventRoutes({ db }: { db: Db }) {
  const r = new Hono();

  r.post('/v1/events', bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    const body = Events.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, message: 'Send { events: [{ name, rcpId?, collectionId? }] }' }, 400);
    const user = userForToken(db, bearer(c));
    const ip = c.req.header('x-forwarded-for')?.split(',')[0].trim() ?? 'local';
    const subject = usageSubject(user?.id ?? null, c.req.header('x-ds-device'), ip);
    const recipeOf = db.prepare('SELECT id FROM discover_recipes WHERE rcp_id = ?');
    const insert = db.prepare(
      'INSERT INTO app_events (at, subject, name, recipe_id, collection_id, props) VALUES (?, ?, ?, ?, ?, ?)',
    );
    const now = Date.now();
    db.transaction(() => {
      for (const e of body.data.events) {
        const recipe = e.rcpId ? ((recipeOf.get(e.rcpId) as { id: string } | undefined)?.id ?? null) : null;
        // The phone's clock, unless it's off by more than a day (offline batches arrive late, but not from the future).
        const at =
          e.at && Math.abs(Date.parse(e.at) - now) < 86_400_000 * 30 && Date.parse(e.at) <= now ? e.at : nowIso();
        insert.run(at, subject, e.name, recipe, e.collectionId ?? null, e.props ? JSON.stringify(e.props) : null);
      }
    })();
    if (user) db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(nowIso(), user.id);
    return c.json({ ok: true });
  });

  r.post('/v1/recipes/updates', bodyLimit({ maxSize: 256 * 1024 }), async (c) => {
    const body = Updates.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, message: 'Send { have: [{ rcpId, version }] }' }, 400);
    return c.json({ ok: true, updates: recipeUpdates(db, body.data.have) });
  });

  return r;
}

/** For each copy a phone has, the shared recipe's newer version, if there is one. */
export function recipeUpdates(db: Db, have: { rcpId: string; version: number }[]): RecipeUpdate[] {
  const byRcp = db.prepare('SELECT * FROM discover_recipes WHERE rcp_id = ?');
  const byId = db.prepare('SELECT * FROM discover_recipes WHERE id = ?');
  const out: RecipeUpdate[] = [];
  for (const h of have) {
    let row = byRcp.get(h.rcpId) as Row | undefined;
    if (!row) continue;
    let movedTo: string | undefined;
    // Merged into another recipe (maybe more than once): hand over the one it lives in now.
    for (let hops = 0; row.merged_into && hops < 5; hops++) {
      const next = byId.get(row.merged_into) as Row | undefined;
      if (!next) break;
      row = next;
      movedTo = row.rcp_id;
    }
    if (!movedTo && row.version <= h.version) continue;
    // Taken down at the creator's request: copies keep only the title, the credit and the link.
    if (row.status === 'removed') {
      out.push({
        rcpId: h.rcpId,
        ...(movedTo ? { movedTo } : {}),
        version: row.version,
        status: 'removed',
        title: row.title,
        servings: row.servings,
        totalMinutes: null,
        ingredients: [],
        steps: [],
        nutrition: null,
        author: row.credit_name ?? row.author,
        sourceUrl: row.source_url,
      });
      continue;
    }
    out.push({
      rcpId: h.rcpId,
      ...(movedTo ? { movedTo } : {}),
      version: row.version,
      status: row.status,
      title: row.title,
      servings: row.servings,
      totalMinutes: row.total_minutes,
      ingredients: JSON.parse(row.ingredients) as Ingredient[],
      steps: JSON.parse(row.steps) as Step[],
      nutrition: row.nutrition ? (JSON.parse(row.nutrition) as Nutrition) : null,
      author: row.credit_name ?? row.author,
      sourceUrl: row.source_url,
    });
  }
  return out;
}
