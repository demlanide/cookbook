import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { logger } from 'hono/logger';
import { z } from 'zod';

import { Ingredient, Step, productCode, type ImportResponse } from '@dinnershelf/shared';

import { askAssistant, isFree, type AssistantInput } from './assistant';
import { findProduct } from './barcode';
import { ownProduct, readLabel, rememberRead, saveProduct, sharedProduct } from './label';
import { userForToken, type AppleIdentity, type GoogleIdentity } from './auth';
import { openDb, type Db } from './db';
import { appLanguage } from './languages';
import { estimateFood, type FoodInput } from './food';
import { sendEmail, type SendEmail } from './email';
import { importFromImages, MAX_IMAGES } from './import/images';
import { estimateNutrition, type NutritionInput } from './import/nutrition';
import { importRecipe, liveDeps, type ImportDeps } from './import/pipeline';
import { swapIngredients, type SwapInput, type SwapResult } from './import/swap';
import { recordImport } from './discover';
import { canImport, countImport, getPlan, usageSubject } from './plan';
import { LinkImports } from './link-imports';
import { ga4Mp, type Ga4Send } from './ga4';
import { metaCapi, type CapiSend } from './meta-capi';
import { flushPlayReports, playSender, type PlaySend } from './play-reports';
import { bearer } from './routes/account';
import { accountRoutes } from './routes/account';
import Stripe from 'stripe';

import { appleVerifier, type AppleVerifier } from './apple-iap';
import { config } from './config';
import { billingRoutes, cancelForDeletedUser, type BillingConfig, type StripeLike } from './routes/billing';
import { adminApp } from './admin';
import { appEventRoutes } from './routes/app-events';
import { landingRoutes } from './routes/landing';
import { testerRoutes, type MailResolver } from './routes/testers';
import type { AvatarDeps } from './avatars';
import { coverRoute, keepCover, origin, type FetchCover } from './covers';
import { backfillLinks, keptFor, knownImport, rememberLinks, sharedOf, withKnownPages } from './import-cache';
import { adminRoutes, discoverRoutes } from './routes/discover';
import { syncRoutes } from './routes/sync';
import { deleteUserFiles } from './sync';

const ImportBody = z.object({ url: z.string().min(1).max(2000) });
const FoodBody = z.object({
  text: z.string().max(600).default(''),
  images: z.array(z.string().min(100).max(4_000_000)).max(3).default([]),
});
const FOOD_DAILY_LIMIT = 150;
/** Looking up packs is free, but not a way to copy the database through us. */
const BARCODE_DAILY_LIMIT = 300;
const LabelBody = z.object({ images: z.array(z.string().min(100).max(4_000_000)).min(1).max(2) });
const amount = z.number().finite().nonnegative().max(20_000);
const ProductBody = z.object({
  name: z.string().trim().min(1).max(120),
  brand: z.string().max(60).nullable(),
  unit: z.enum(['g', 'ml']),
  per: amount.positive(),
  kcal: amount,
  protein: amount,
  carbs: amount,
  fat: amount,
  serving: amount.nullable(),
  pack: amount.nullable(),
});
const AssistantBody = z.object({
  text: z.string().max(2000).default(''),
  images: z.array(z.string().min(100).max(4_000_000)).max(2).default([]),
  history: z
    .array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().min(1).max(4000) }))
    .max(12)
    .default([]),
  diets: z.array(z.string().max(40)).max(20).default([]),
  allergies: z.array(z.string().max(40)).max(30).default([]),
  household: z.number().int().min(1).max(20).default(1),
});

/** Base64 JPEGs, resized on the phone to about 1280px wide. */
const ImagesBody = z.object({
  kind: z.enum(['screenshots', 'cookbook']),
  images: z.array(z.string().min(100).max(4_000_000)).min(1).max(MAX_IMAGES),
});

const SwapBody = z.object({
  title: z.string().max(300),
  ingredients: z.array(Ingredient).min(1).max(200),
  steps: z.array(Step).max(100),
  replace: z.array(z.number().int().min(0)).min(1).max(20),
  reason: z.string().min(2).max(200),
  /** When given, the swapped recipe's nutrition comes back too, as part of the same AI use. */
  servings: z.number().int().positive().max(100).optional(),
});

const NutritionBody = z.object({
  title: z.string().max(300),
  servings: z.number().int().positive().max(100),
  ingredients: z.array(Ingredient).max(200),
});

export type AppDeps = {
  /** Defaults to an in-memory database, for tests. */
  db?: Db;
  sendEmail?: SendEmail;
  verifyApple?: (identityToken: string) => Promise<AppleIdentity>;
  verifyGoogle?: (idToken: string) => Promise<GoogleIdentity>;
  importDeps?: ImportDeps;
  adminToken?: string | null;
  /** Folder for synced photos. Defaults to a temporary folder, for tests. */
  dataDir?: string;
  /** Stripe client; by default one is made from STRIPE_SECRET_KEY when set. */
  stripe?: StripeLike | null;
  /** Checks Apple's signed purchases; tests bring their own. */
  apple?: AppleVerifier;
  billing?: Partial<BillingConfig>;
  estimateNutrition?: (input: NutritionInput) => ReturnType<typeof estimateNutrition>;
  swapIngredients?: (input: SwapInput) => Promise<SwapResult>;
  estimateFood?: typeof estimateFood;
  findProduct?: (code: string) => ReturnType<typeof findProduct>;
  readLabel?: typeof readLabel;
  askAssistant?: typeof askAssistant;
  avatarDeps?: AvatarDeps;
  /** Downloads covers to keep; tests pass a fake. */
  fetchCover?: FetchCover;
  /** Reports Android purchases to Google Play; by default from PLAY_SERVICE_ACCOUNT_JSON. */
  playSend?: PlaySend | null;
  /** Sends purchases to Meta's Conversions API; by default from META_PIXEL_ID and META_CAPI_TOKEN. */
  metaCapi?: CapiSend | null;
  /** Sends purchases to GA4's Measurement Protocol; by default from GA4_MEASUREMENT_ID and GA4_API_SECRET. */
  ga4?: Ga4Send | null;
  /** DNS for the Android tester sign-up's mail-domain check; tests pass a fake. */
  mailResolver?: MailResolver;
};

/** The commit the running image was built from (deploy writes /app/COMMIT); GitHub waits for it. */
const COMMIT = (() => {
  try {
    return readFileSync(path.join(process.cwd(), '..', '..', 'COMMIT'), 'utf8').trim() || null;
  } catch {
    return null;
  }
})();

/** The HTTP app, separate from the listener so tests can call it directly. */
export function createApp(deps: AppDeps = {}) {
  const app = new Hono();
  if (process.env.NODE_ENV !== 'test') app.use(logger());
  const importDeps = deps.importDeps ?? liveDeps;
  const db = deps.db ?? openDb(':memory:');
  backfillLinks(db);

  app.get('/health', (c) => c.json({ ok: true, commit: COMMIT }));
  const mail = deps.sendEmail ?? sendEmail;
  const dataDir = deps.dataDir ?? path.join(tmpdir(), `dinnershelf-test-${process.pid}`);
  const stripe =
    deps.stripe !== undefined
      ? deps.stripe
      : config.stripeSecretKey
        ? (new Stripe(config.stripeSecretKey) as StripeLike)
        : null;
  const billing: BillingConfig = {
    priceId: config.stripePriceId,
    monthlyPriceId: config.stripeMonthlyPriceId,
    landingCouponId: config.stripeLandingCouponId,
    foundingCouponId: config.stripeFoundingCouponId,
    lifetimePriceId: config.stripeLifetimePriceId,
    offerEndsAt: config.offerEndsAt,
    lifetimeSeats: config.lifetimeSeats,
    siteUrl: config.siteUrl,
    webhookSecret: config.stripeWebhookSecret,
    publicUrl: config.publicUrl,
    trialDays: 7,
    playPackageName: config.playPackageName,
    ...deps.billing,
  };
  const playSend = deps.playSend !== undefined ? deps.playSend : playSender(config.playServiceAccount);
  const reportToPlay = () => void flushPlayReports(db, playSend).catch(() => {});
  // Retries what Google didn't take (outages, a refund waiting for its payment).
  if (playSend && process.env.NODE_ENV !== 'test') {
    setInterval(reportToPlay, 15 * 60_000).unref();
    reportToPlay();
  }
  app.route(
    '/',
    accountRoutes({
      db,
      sendEmail: mail,
      verifyApple: deps.verifyApple,
      verifyGoogle: deps.verifyGoogle,
      beforeDeleteUser: (id) => cancelForDeletedUser(db, stripe, id),
      onDeleteUser: (id) => deleteUserFiles(dataDir, id),
    }),
  );
  app.route('/', syncRoutes({ db, dataDir }));
  const sendPurchase =
    deps.metaCapi !== undefined
      ? deps.metaCapi
      : metaCapi({ pixelId: config.metaPixelId, token: config.metaCapiToken });
  const sendGa4Purchase =
    deps.ga4 !== undefined ? deps.ga4 : ga4Mp({ measurementId: config.ga4MeasurementId, apiSecret: config.ga4ApiSecret });
  app.route('/', billingRoutes({ db, stripe, config: billing, apple: deps.apple ?? appleVerifier({ bundleId: config.appleBundleId, appId: config.appleAppId }), onPlayReport: reportToPlay, sendPurchase, sendGa4Purchase }));
  app.route('/', discoverRoutes({ db, dataDir, sendEmail: mail, avatarDeps: deps.avatarDeps }));
  app.route('/', adminRoutes({ db, adminToken: deps.adminToken }));
  app.route('/', landingRoutes({ db, offer: billing }));
  app.route('/', testerRoutes({ db, sendEmail: mail, resolver: deps.mailResolver }));
  app.route('/', appEventRoutes({ db }));
  app.route('/', adminApp({ db, dataDir, importDeps, stripe, fetchCover: deps.fetchCover }));

  /**
   * Reads a recipe from a link. Answers 200 with { ok: true, draft } or { ok: false, error }
   * for expected outcomes (no recipe, private post); 400 only for a malformed request.
   * The video path can take up to a couple of minutes.
   */
  /** Who an import counts against, and whether they have one left this month. */
  const quota = (c: Context) => {
    const user = userForToken(db, bearer(c));
    const ip = c.req.header('x-forwarded-for')?.split(',')[0].trim() ?? 'local';
    const subject = usageSubject(user?.id ?? null, c.req.header('x-ds-device'), ip);
    const plan = getPlan(db, subject, user?.id ?? null);
    return { subject, plan };
  };
  const REMOVED = {
    ok: false as const,
    error: 'removed' as const,
    message: 'The creator asked us not to save this recipe',
  };
  const limitReached = (plan: ReturnType<typeof getPlan>) => ({
    ok: false as const,
    error: 'limit' as const,
    message: `That’s all ${plan.importLimit} free AI uses this month`,
    resetsAt: plan.resetsAt,
    limit: plan.importLimit ?? undefined,
  });

  /** The plan and this month's imports, signed in or not. */
  app.get('/plan', (c) => c.json({ ok: true, plan: quota(c).plan }));

  /**
   * Reads a link for someone: the kept recipe when anyone brought this post before, otherwise the
   * import steps. Counts toward the free imports only when a recipe comes back.
   */
  const readLink = async (url: string, subject: string, base: string): Promise<ImportResponse> => {
    // The creator asked us to take it down: not read again, not saved, not counted.
    if (keptFor(db, url)?.status === 'removed') return REMOVED;
    // Someone brought this post before: the kept recipe, at once. It still counts as an import.
    const known = knownImport(db, url, (id) => `${base}${coverRoute(id)}`);
    if (known) {
      countImport(db, subject);
      void keepCover(db, dataDir, known.id, known.response.ok ? known.response.thumbnailUrl : null, deps.fetchCover);
      return known.response.ok ? { ...known.response, shared: sharedOf(db, known.id) } : known.response;
    }
    const result = await importRecipe(url, withKnownPages(db, importDeps));
    // Only a recipe that was actually read counts toward the free imports.
    if (result.ok) countImport(db, subject);
    // Kept for Discover (it only appears there once someone saves it) and for the next person
    // who brings any link to the same post.
    const keptId = result.ok ? recordImport(db, result) : null;
    if (result.ok && keptId) {
      // The site page too, so whoever brings the site's link gets this same recipe.
      rememberLinks(db, [url, result.draft.source.url ?? '', result.draft.source.recipeUrl ?? ''], keptId);
      // Reached through a new link to a post its creator had taken down.
      if (keptFor(db, url)?.status === 'removed') return REMOVED;
      void keepCover(db, dataDir, keptId, result.thumbnailUrl, deps.fetchCover);
      return { ...result, shared: sharedOf(db, keptId) };
    }
    if (!result.ok && result.error === 'failed') console.error('import failed', url, result.message);
    // The app tells people unsupported sites are logged so support can be added.
    if (!result.ok && result.error === 'unsupported') console.warn('import unsupported site', url, result.message);
    return hideInternals(result);
  };

  /** Waits for the answer: the app before build 3. */
  app.post('/import', bodyLimit({ maxSize: 8 * 1024 }), async (c) => {
    const body = ImportBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, error: 'invalid_link', message: 'Send { url }' }, 400);
    const { subject, plan } = quota(c);
    if (!canImport(plan)) return c.json(limitReached(plan));
    return c.json(await readLink(body.data.url, subject, origin(c)));
  });

  /**
   * Hands a link over to read on the server and answers at once with a job; the phone can close
   * and ask later (GET /import/jobs/:id). Links still being read count toward the free limit.
   */
  const linkImports = new LinkImports(db, readLink);
  linkImports.resume();
  app.post('/import/jobs', bodyLimit({ maxSize: 8 * 1024 }), async (c) => {
    const body = ImportBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, error: 'invalid_link', message: 'Send { url }' }, 400);
    const { subject, plan } = quota(c);
    const open = linkImports.openFor(subject);
    const left = plan.importLimit === null || plan.importsUsed + open < plan.importLimit;
    // Answers that need no reading are done at once; a known recipe is too, without the queue.
    const known = !left
      ? limitReached(plan)
      : keptFor(db, body.data.url)?.status === 'removed' || knownImport(db, body.data.url, () => '')
        ? await readLink(body.data.url, subject, origin(c))
        : undefined;
    return c.json({ ok: true, job: linkImports.add(subject, body.data.url, origin(c), known) });
  });

  app.get('/import/jobs/:id', (c) => {
    const job = linkImports.get(c.req.param('id'));
    return job ? c.json({ ok: true, job }) : c.json({ ok: false, message: 'No such import' }, 404);
  });

  /** Reads a recipe from screenshots or photos of a cookbook page. */
  app.post('/import/images', bodyLimit({ maxSize: 25 * 1024 * 1024 }), async (c) => {
    const body = ImagesBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, error: 'failed', message: 'Send { kind, images }' }, 400);
    const { subject, plan } = quota(c);
    if (!canImport(plan)) return c.json(limitReached(plan));
    const result = await importFromImages(body.data.kind, body.data.images, importDeps);
    if (result.ok) countImport(db, subject);
    if (!result.ok && result.error === 'failed') console.error('image import failed', result.message);
    return c.json(hideInternals(result));
  });

  /** Per-serving nutrition for a typed-in or edited recipe. */
  app.post('/nutrition', bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    const body = NutritionBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, message: 'Send { title, servings, ingredients }' }, 400);
    const { subject, plan } = quota(c);
    if (!canImport(plan)) return c.json(limitReached(plan));
    try {
      const { english, ...nutrition } = await (deps.estimateNutrition ?? estimateNutrition)(body.data);
      countImport(db, subject);
      return c.json({ ok: true, nutrition, english });
    } catch (err) {
      console.error('nutrition failed', err instanceof Error ? err.message : err);
      return c.json({ ok: false, message: 'Something went wrong' }, 502);
    }
  });

  /**
   * Quick add: calories and macros from "2 eggs and toast" and/or photos of the plate. An AI use,
   * like an import; Premium is unlimited but still capped per day so it can't serve as a free model.
   */
  const foodCalls = new Map<string, { day: string; count: number }>();
  /** Counts a call against the day's cap; false when the cap is reached. */
  const underDailyCap = (subject: string, limit = FOOD_DAILY_LIMIT) => {
    const day = new Date().toISOString().slice(0, 10);
    const used = foodCalls.get(subject);
    const count = used?.day === day ? used.count : 0;
    if (count >= limit) return false;
    foodCalls.set(subject, { day, count: count + 1 });
    return true;
  };
  app.post('/food/estimate', bodyLimit({ maxSize: 12 * 1024 * 1024 }), async (c) => {
    const body = FoodBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success || (!body.data.text.trim() && body.data.images.length === 0))
      return c.json({ ok: false, message: 'Send { text } or { images }' }, 400);
    const { subject, plan } = quota(c);
    if (!canImport(plan)) return c.json(limitReached(plan));
    if (!underDailyCap(subject))
      return c.json({ ok: false, error: 'limit', message: 'That’s a lot of logging for one day' });
    try {
      const estimate = await (deps.estimateFood ?? estimateFood)({ ...(body.data as FoodInput), lang: appLanguage(c) });
      if (estimate) countImport(db, subject);
      return estimate
        ? c.json({ ok: true, estimate })
        : c.json({ ok: false, error: 'not_food', message: 'No food or drink found' });
    } catch (err) {
      console.error('food estimate failed', err instanceof Error ? err.message : err);
      return c.json({ ok: false, error: 'failed', message: 'Something went wrong' }, 502);
    }
  });

  /** What's in a pack, by its barcode. No AI, so it's free and leaves the month's uses alone. */
  app.get('/food/barcode/:code', async (c) => {
    const code = productCode(c.req.param('code'));
    if (!code) return c.json({ ok: false, error: 'invalid' });
    const { subject } = quota(c);
    if (!underDailyCap(`barcode:${subject}`, BARCODE_DAILY_LIMIT)) return c.json({ ok: false, error: 'limit' });
    const own = ownProduct(db, code, subject);
    if (own) return c.json({ ok: true, product: own });
    try {
      const found = await (deps.findProduct ?? findProduct)(code);
      const added = found.ok ? null : sharedProduct(db, code);
      return c.json(added ? { ok: true, product: added } : found);
    } catch (err) {
      const added = sharedProduct(db, code);
      if (added) return c.json({ ok: true, product: added });
      console.error('barcode lookup failed', err instanceof Error ? err.message : err);
      return c.json({ ok: false, error: 'failed' }, 502);
    }
  });

  /** Reads a pack's label from photos of it: one AI use. Nothing is kept until the person has checked it. */
  app.post('/food/barcode/:code/label', bodyLimit({ maxSize: 9 * 1024 * 1024 }), async (c) => {
    const code = productCode(c.req.param('code'));
    const body = LabelBody.safeParse(await c.req.json().catch(() => null));
    if (!code || !body.success) return c.json({ ok: false, message: 'Send { images }' }, 400);
    const { subject, plan } = quota(c);
    if (!canImport(plan)) return c.json(limitReached(plan));
    if (!underDailyCap(subject)) return c.json({ ok: false, error: 'busy', message: 'That’s a lot for one day' });
    try {
      const label = await (deps.readLabel ?? readLabel)(body.data.images);
      if (!label) return c.json({ ok: false, error: 'unreadable' });
      countImport(db, subject);
      rememberRead(db, code, subject, label);
      return c.json({ ok: true, label });
    } catch (err) {
      console.error('label reading failed', err instanceof Error ? err.message : err);
      return c.json({ ok: false, error: 'failed', message: 'Something went wrong' }, 502);
    }
  });

  /** Keeps a pack someone added, read from its label or typed in. Free. */
  app.put('/food/barcode/:code', bodyLimit({ maxSize: 8 * 1024 }), async (c) => {
    const code = productCode(c.req.param('code'));
    const body = ProductBody.safeParse(await c.req.json().catch(() => null));
    if (!code || !body.success) return c.json({ ok: false, error: 'invalid' }, 400);
    const { subject } = quota(c);
    if (!underDailyCap(`barcode:${subject}`, BARCODE_DAILY_LIMIT)) return c.json({ ok: false, error: 'limit' });
    const product = saveProduct(db, code, subject, body.data);
    return product ? c.json({ ok: true, product }) : c.json({ ok: false, error: 'invalid' });
  });

  /** "Ask anything": one AI use an answer unless it only finds or adds what is free anyway, under the same daily cap as the food log. */
  app.post('/assistant', bodyLimit({ maxSize: 9 * 1024 * 1024 }), async (c) => {
    const body = AssistantBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success || (!body.data.text.trim() && body.data.images.length === 0))
      return c.json({ ok: false, message: 'Send { text } or { images }' }, 400);
    const { subject, plan } = quota(c);
    if (!canImport(plan)) return c.json(limitReached(plan));
    if (!underDailyCap(subject)) return c.json({ ok: false, error: 'busy', message: 'That’s a lot for one day' });
    try {
      const answer = await (deps.askAssistant ?? askAssistant)({ ...(body.data as AssistantInput), lang: appLanguage(c) });
      if (!isFree(answer)) countImport(db, subject);
      return c.json({ ok: true, answer });
    } catch (err) {
      console.error('assistant failed', err instanceof Error ? err.message : err);
      return c.json({ ok: false, error: 'failed', message: 'Something went wrong' }, 502);
    }
  });

  /** "Swap" on an allergy or diet warning: a substitute, with the steps adjusted to match. */
  app.post('/swap', bodyLimit({ maxSize: 128 * 1024 }), async (c) => {
    const body = SwapBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success)
      return c.json({ ok: false, message: 'Send { title, ingredients, steps, replace, reason }' }, 400);
    if (body.data.replace.some((i) => i >= body.data.ingredients.length)) {
      return c.json({ ok: false, message: 'No such ingredient' }, 400);
    }
    const { subject, plan } = quota(c);
    if (!canImport(plan)) return c.json(limitReached(plan));
    try {
      const result = await (deps.swapIngredients ?? swapIngredients)(body.data);
      countImport(db, subject);
      // The substitute moves the numbers a little; refreshed here so it stays one AI use.
      const nutrition = body.data.servings
        ? await (deps.estimateNutrition ?? estimateNutrition)({
            title: body.data.title,
            servings: body.data.servings,
            ingredients: result.ingredients,
          }).catch(() => null)
        : null;
      return c.json({ ok: true, ...result, nutrition });
    } catch (err) {
      console.error('swap failed', err instanceof Error ? err.message : err);
      return c.json({ ok: false, message: 'Something went wrong' }, 502);
    }
  });

  return app;
}

/** Internal failure details stay in the server log. */
function hideInternals<T extends { ok: boolean; error?: string; message?: string }>(result: T): T {
  return result.ok || result.error !== 'failed' ? result : { ...result, message: 'Something went wrong' };
}
