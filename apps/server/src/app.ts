import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { logger } from 'hono/logger';
import { z } from 'zod';

import { importRecipe, liveDeps, type ImportDeps } from './import/pipeline';

const ImportBody = z.object({ url: z.string().min(1).max(2000) });

/** The HTTP app, separate from the listener so tests can call it directly. */
export function createApp(deps: { importDeps?: ImportDeps } = {}) {
  const app = new Hono();
  if (process.env.NODE_ENV !== 'test') app.use(logger());

  app.get('/health', (c) => c.json({ ok: true }));

  /**
   * Reads a recipe from a link. Answers 200 with { ok: true, draft } or { ok: false, error }
   * for expected outcomes (no recipe, private post); 400 only for a malformed request.
   * The video path can take up to a couple of minutes.
   */
  app.post('/import', bodyLimit({ maxSize: 8 * 1024 }), async (c) => {
    const body = ImportBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, error: 'invalid_link', message: 'Send { url }' }, 400);
    const result = await importRecipe(body.data.url, deps.importDeps ?? liveDeps);
    if (!result.ok && result.error === 'failed') console.error('import failed', body.data.url, result.message);
    // The app tells people unsupported sites are logged so support can be added.
    if (!result.ok && result.error === 'unsupported') console.warn('import unsupported site', body.data.url, result.message);
    // Internal failure details stay in the server log.
    return c.json(result.ok || result.error !== 'failed' ? result : { ...result, message: 'Something went wrong' });
  });

  return app;
}
