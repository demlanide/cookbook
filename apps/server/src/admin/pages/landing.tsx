import { Hono } from 'hono';

import { requireScreen, type AdminEnv } from '../auth';
import { render, type AdminDeps } from '../page';
import { PageHeader } from '../ui';

/** Landing analytics. Pages under /admin/landing, its JSON API under /admin/v1. */
export function landingRoutes({ db }: AdminDeps) {
  const r = new Hono<AdminEnv>();
  r.use('/admin/landing', requireScreen('landing'));
  r.use('/admin/landing/*', requireScreen('landing'));

  r.get('/admin/landing', (c) =>
    render(c, db, 'landing', 'Landing analytics', <PageHeader title="Landing" italic="analytics" sub="Coming up" />),
  );
  return r;
}
