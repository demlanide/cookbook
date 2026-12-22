import { Hono, type MiddlewareHandler } from 'hono';
import { z } from 'zod';

import { DISCOVER_CATEGORIES, DISCOVER_SORTS,
  PLAN_SLOTS } from '@dinnershelf/shared';

import { userForToken } from '../auth';
import { origin, readCover, withOrigin } from '../covers';
import { AVATAR_PLATFORMS, getAvatar, type AvatarDeps, type AvatarPlatform } from '../avatars';
import { config } from '../config';
import type { Db } from '../db';
import {
  categoryCounts,
  discoverIngredients,
  countSave,
  createCreatorRequest,
  createEdit,
  discoverHome,
  getDiscoverRecipe,
  getEdit,
  listCreatorRequests,
  listDiscover,
  prefsFrom,
  publishImport,
  REPORT_REASONS,
  reportRecipe,
  resolveCreatorRequest,
  setFollow,
} from '../discover';
import { claimRef } from '../admin/claims-data';
import { claimEmail, creatorsEmail, type SendEmail } from '../email';
import { usageSubject } from '../plan';
import { bearer, requireUser, type Env } from './account';

const Report = z.object({
  reason: z.enum(REPORT_REASONS),
  note: z.string().max(500).optional(),
});

const ListQuery = z.object({
  category: z.enum(DISCOVER_CATEGORIES).optional(),
  meal: z.enum(PLAN_SLOTS).optional(),
  sort: z.enum(DISCOVER_SORTS).optional(),
  q: z.string().max(100).optional(),
  creator: z.string().max(200).optional(),
  /** Comma-separated ingredients at hand. */
  have: z
    .string()
    .max(600)
    .optional()
    .transform((v) =>
      v
        ?.split(',')
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 20),
    ),
  offset: z.coerce.number().int().min(0).max(10_000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const Publish = z.object({ url: z.url().max(2000) });
const Follow = z.object({ creator: z.string().min(3).max(200), on: z.boolean() });
const CreatorRequest = z.object({
  action: z.enum(['remove', 'fix', 'claim']),
  creditTo: z.string().trim().max(300).nullable().optional(),
  email: z.email().max(300),
  message: z.string().trim().max(2000).nullable().optional(),
  source: z.enum(['app', 'web', 'email']).optional(),
});

/** Discover is free and needs no account; following creators does. */
export function discoverRoutes({
  db,
  dataDir,
  sendEmail,
  avatarDeps,
}: {
  db: Db;
  dataDir: string;
  sendEmail: SendEmail;
  avatarDeps?: AvatarDeps;
}) {
  const r = new Hono<Env>();

  /** Our copy of a Discover recipe's cover. */
  r.get('/discover/recipes/:id/cover', async (c) => {
    const cover = await readCover(db, dataDir, c.req.param('id'));
    if (!cover) return c.body(null, 404);
    return c.body(new Uint8Array(cover.data), 200, {
      'content-type': cover.mime,
      'cache-control': 'public, max-age=604800, immutable',
    });
  });

  /** A creator's profile picture, or 404 so the app shows their initial. */
  r.get('/discover/creators/:platform/:handle/avatar', async (c) => {
    const platform = c.req.param('platform') as AvatarPlatform;
    if (!AVATAR_PLATFORMS.includes(platform)) return c.body(null, 404);
    const avatar = await getAvatar(db, platform, c.req.param('handle'), avatarDeps);
    if (!avatar) return c.body(null, 404, { 'cache-control': 'public, max-age=3600' });
    return c.body(new Uint8Array(avatar.data), 200, {
      'content-type': avatar.mime,
      'cache-control': 'public, max-age=86400',
    });
  });

  r.get('/discover', (c) =>
    c.json(
      withOrigin(
        { ok: true, ...discoverHome(db, userForToken(db, bearer(c))?.id ?? null, Date.now(), prefsFrom(c.req.query())) },
        origin(c),
      ),
    ),
  );

  r.get('/discover/list', (c) => {
    const q = ListQuery.safeParse(c.req.query());
    if (!q.success) return c.json({ ok: false, message: 'Bad query' }, 400);
    const prefs = prefsFrom(c.req.query());
    return c.json(
      withOrigin({ ok: true, ...listDiscover(db, { ...q.data, prefs }), categoryCounts: categoryCounts(db, prefs) }, origin(c)),
    );
  });

  r.get('/discover/ingredients', (c) => c.json({ ok: true, ingredients: discoverIngredients(db) }));

  r.get('/discover/recipes/:id', (c) => {
    const recipe = getDiscoverRecipe(db, c.req.param('id'));
    return recipe
      ? c.json(withOrigin({ ok: true, recipe }, origin(c)))
      : c.json({ ok: false, message: 'Not in Discover' }, 404);
  });

  r.get('/discover/edits/:id', (c) => {
    const edit = getEdit(db, c.req.param('id'), prefsFrom(c.req.query()));
    return edit
      ? c.json(withOrigin({ ok: true, edit }, origin(c)))
      : c.json({ ok: false, message: 'No such Edit' }, 404);
  });

  /** The phone saved a recipe it imported from this link. Anonymous: who saved it is not kept. */
  r.post('/discover/publish', async (c) => {
    const body = Publish.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, message: 'Send { url }' }, 400);
    return c.json({ ok: true, id: publishImport(db, body.data.url) });
  });

  r.post('/discover/recipes/:id/save', async (c) => {
    // Optional { collection } when saved from inside a collection, for A5's saves per collection.
    const body = (await c.req.json().catch(() => null)) as { collection?: unknown } | null;
    const collection = typeof body?.collection === 'string' && body.collection.length < 80 ? body.collection : null;
    countSave(db, c.req.param('id'), collection ? `discover:${collection}` : 'discover');
    return c.json({ ok: true });
  });

  /** Anyone can report a recipe (App Store guideline 1.2). Who reported isn't shown to anyone. */
  r.post('/discover/recipes/:id/report', async (c) => {
    const body = Report.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, message: 'Pick a reason' }, 400);
    const user = userForToken(db, bearer(c));
    const ip = c.req.header('x-forwarded-for')?.split(',')[0].trim() ?? 'local';
    const result = reportRecipe(db, {
      recipeId: c.req.param('id'),
      reason: body.data.reason,
      note: body.data.note ?? null,
      subject: usageSubject(user?.id ?? null, c.req.header('x-ds-device'), ip),
    });
    if (result === 'not_found') return c.json({ ok: false, message: 'Not in Discover' }, 404);
    if (result === 'too_many')
      return c.json({ ok: false, message: 'That’s a lot of reports today. Try tomorrow.' }, 429);
    return c.json({ ok: true });
  });

  r.post('/discover/follow', requireUser(db), async (c) => {
    const body = Follow.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, message: 'Send { creator, on }' }, 400);
    setFollow(db, c.get('user').id, body.data.creator, body.data.on);
    return c.json({ ok: true });
  });

  r.post('/discover/recipes/:id/creator-request', async (c) => {
    const body = CreatorRequest.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, message: 'Check the email address' }, 400);
    const { action, creditTo, email, message, source } = body.data;
    if (action === 'fix' && !creditTo) return c.json({ ok: false, message: 'Say who to credit' }, 400);
    const req = createCreatorRequest(db, {
      recipeId: c.req.param('id'),
      action,
      creditTo: creditTo ?? null,
      email,
      message: message ?? null,
      source: source ?? 'app',
    });
    if (!req) return c.json({ ok: false, message: 'Not in Discover' }, 404);
    console.log(`creator request ${req.id}: ${action} for ${c.req.param('id')}, DM code ${req.code}`);
    const recipe = getDiscoverRecipe(db, c.req.param('id'));
    const received = claimEmail('received', {
      ref: claimRef(req.id),
      recipe: recipe?.title ?? 'your recipe',
      code: req.code,
      asked: { action, creditTo: creditTo ?? null },
    });
    await sendEmail(email, received.subject, received.text, { replyTo: creatorsEmail() }).catch((err) =>
      console.error('claim receipt email failed', err),
    );
    const admin = process.env.DS_ADMIN_EMAIL;
    if (admin) {
      await sendEmail(
        admin,
        `Creator request: ${action}`,
        `Recipe ${c.req.param('id')}\nAction: ${action}\nCredit to: ${creditTo ?? '-'}\nReply to: ${email}\nDM code: ${req.code}\nRequest: ${req.id}`,
        { replyTo: email },
      ).catch((err) => console.error('admin email failed', err));
    }
    return c.json({ ok: true });
  });

  return r;
}

const Resolve = z.object({ approve: z.boolean() });
const NewEdit = z.object({
  title: z.string().min(3).max(120),
  blurb: z.string().max(600),
  recipeIds: z.array(z.string()).min(1).max(40),
});

/** Owner-only routes. Off unless DS_ADMIN_TOKEN is set; send it as `Authorization: Bearer <token>`. */
export function adminRoutes({ db, adminToken = config.adminToken }: { db: Db; adminToken?: string | null }) {
  const r = new Hono();
  // Each route checks the token itself: a blanket /admin/* guard would also catch the admin panel's pages.
  const guard: MiddlewareHandler = async (c, next) => {
    if (!adminToken || bearer(c) !== adminToken) return c.json({ ok: false }, 404);
    await next();
  };
  r.get('/admin/creator-requests', guard, (c) => c.json({ ok: true, requests: listCreatorRequests(db) }));
  r.post('/admin/creator-requests/:id', guard, async (c) => {
    const body = Resolve.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, message: 'Send { approve }' }, 400);
    return c.json({ ok: resolveCreatorRequest(db, c.req.param('id'), body.data.approve) });
  });
  r.post('/admin/edits', guard, async (c) => {
    const body = NewEdit.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, message: 'Send { title, blurb, recipeIds }' }, 400);
    return c.json({ ok: true, id: createEdit(db, body.data) });
  });
  r.get('/admin/discover', guard, (c) => c.json({ ok: true, ...listDiscover(db, { limit: 500 }) }));
  return r;
}
