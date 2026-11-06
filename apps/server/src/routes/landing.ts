import { Hono } from 'hono';

import type { Db } from '../db';

/** Landing page events (POST /e) and store redirects (GET /go/:store), for A1. Filled in with A1. */
export function landingRoutes({ db }: { db: Db }) {
  void db;
  return new Hono();
}
