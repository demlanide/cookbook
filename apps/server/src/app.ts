import { Hono } from 'hono';
import { logger } from 'hono/logger';

/** The HTTP app, separate from the listener so tests can call it directly. */
export function createApp() {
  const app = new Hono();
  if (process.env.NODE_ENV !== 'test') app.use(logger());

  app.get('/health', (c) => c.json({ ok: true }));

  return app;
}
