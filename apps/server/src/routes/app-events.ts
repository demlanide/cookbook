import { Hono } from 'hono';

import type { Db } from '../db';

/** Events from the app (POST /v1/events) and recipe updates for phones (GET /v1/recipes/updates). */
export function appEventRoutes({ db }: { db: Db }) {
  void db;
  return new Hono();
}
