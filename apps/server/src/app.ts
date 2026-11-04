import { tmpdir } from 'node:os';
import path from 'node:path';

import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { logger } from 'hono/logger';
import { z } from 'zod';

import { Ingredient } from '@ladle/shared';

import type { AppleIdentity } from './auth';
import { openDb, type Db } from './db';
import { sendEmail, type SendEmail } from './email';
import { importFromImages, MAX_IMAGES } from './import/images';
import { estimateNutrition, type NutritionInput } from './import/nutrition';
import { importRecipe, liveDeps, type ImportDeps } from './import/pipeline';
import { recordImport } from './discover';
import { accountRoutes } from './routes/account';
import { adminRoutes, discoverRoutes } from './routes/discover';
import { syncRoutes } from './routes/sync';
import { deleteUserFiles } from './sync';

const ImportBody = z.object({ url: z.string().min(1).max(2000) });

/** Base64 JPEGs, resized on the phone to about 1280px wide. */
const ImagesBody = z.object({
  kind: z.enum(['screenshots', 'cookbook']),
  images: z.array(z.string().min(100).max(4_000_000)).min(1).max(MAX_IMAGES),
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
  importDeps?: ImportDeps;
  adminToken?: string | null;
  /** Folder for synced photos. Defaults to a temporary folder, for tests. */
  dataDir?: string;
  estimateNutrition?: (input: NutritionInput) => ReturnType<typeof estimateNutrition>;
};

/** The HTTP app, separate from the listener so tests can call it directly. */
export function createApp(deps: AppDeps = {}) {
  const app = new Hono();
  if (process.env.NODE_ENV !== 'test') app.use(logger());
  const importDeps = deps.importDeps ?? liveDeps;
  const db = deps.db ?? openDb(':memory:');

  app.get('/health', (c) => c.json({ ok: true }));
  const mail = deps.sendEmail ?? sendEmail;
  const dataDir = deps.dataDir ?? path.join(tmpdir(), `ladle-test-${process.pid}`);
  app.route(
    '/',
    accountRoutes({
      db,
      sendEmail: mail,
      verifyApple: deps.verifyApple,
      onDeleteUser: (id) => deleteUserFiles(dataDir, id),
    }),
  );
  app.route('/', syncRoutes({ db, dataDir }));
  app.route('/', discoverRoutes({ db, sendEmail: mail }));
  app.route('/', adminRoutes({ db, adminToken: deps.adminToken }));

  /**
   * Reads a recipe from a link. Answers 200 with { ok: true, draft } or { ok: false, error }
   * for expected outcomes (no recipe, private post); 400 only for a malformed request.
   * The video path can take up to a couple of minutes.
   */
  app.post('/import', bodyLimit({ maxSize: 8 * 1024 }), async (c) => {
    const body = ImportBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, error: 'invalid_link', message: 'Send { url }' }, 400);
    const result = await importRecipe(body.data.url, importDeps);
    // Kept for Discover; it only appears there once someone saves it.
    if (result.ok) recordImport(db, result);
    if (!result.ok && result.error === 'failed') console.error('import failed', body.data.url, result.message);
    // The app tells people unsupported sites are logged so support can be added.
    if (!result.ok && result.error === 'unsupported') {
      console.warn('import unsupported site', body.data.url, result.message);
    }
    return c.json(hideInternals(result));
  });

  /** Reads a recipe from screenshots or photos of a cookbook page. */
  app.post('/import/images', bodyLimit({ maxSize: 25 * 1024 * 1024 }), async (c) => {
    const body = ImagesBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, error: 'failed', message: 'Send { kind, images }' }, 400);
    const result = await importFromImages(body.data.kind, body.data.images, importDeps);
    if (!result.ok && result.error === 'failed') console.error('image import failed', result.message);
    return c.json(hideInternals(result));
  });

  /** Per-serving nutrition for a typed-in or edited recipe. */
  app.post('/nutrition', bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    const body = NutritionBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, message: 'Send { title, servings, ingredients }' }, 400);
    try {
      const nutrition = await (deps.estimateNutrition ?? estimateNutrition)(body.data);
      return c.json({ ok: true, nutrition });
    } catch (err) {
      console.error('nutrition failed', err instanceof Error ? err.message : err);
      return c.json({ ok: false, message: 'Something went wrong' }, 502);
    }
  });

  return app;
}

/** Internal failure details stay in the server log. */
function hideInternals<T extends { ok: boolean; error?: string; message?: string }>(result: T): T {
  return result.ok || result.error !== 'failed' ? result : { ...result, message: 'Something went wrong' };
}
