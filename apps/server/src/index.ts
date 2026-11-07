import './env';

import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';

import { createApp } from './app';
import { config } from './config';
import { openDb } from './db';

mkdirSync(path.dirname(config.dbPath), { recursive: true });
mkdirSync(config.dataDir, { recursive: true });
const db = openDb(config.dbPath);

const app = new Hono();
app.route('/', createApp({ db, dataDir: config.dataDir }));
// Locally the landing page is served here too, so its /e, /go and /checkout calls reach this server
// as they do behind Caddy in production.
if (process.env.NODE_ENV !== 'production') {
  const site = path.relative(process.cwd(), path.resolve(import.meta.dirname, '../../web/public'));
  app.get('*', serveStatic({ root: site }));
}

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`Dinner Shelf server on http://localhost:${info.port}`);
  if (process.env.NODE_ENV !== 'production') console.log(`Landing page on http://localhost:${info.port}/`);
});
