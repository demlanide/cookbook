import './env';

import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { serve } from '@hono/node-server';

import { createApp } from './app';
import { config } from './config';
import { openDb } from './db';

mkdirSync(path.dirname(config.dbPath), { recursive: true });
mkdirSync(config.dataDir, { recursive: true });
const db = openDb(config.dbPath);

serve({ fetch: createApp({ db, dataDir: config.dataDir }).fetch, port: config.port }, (info) => {
  console.log(`Dinner Shelf server on http://localhost:${info.port}`);
});
