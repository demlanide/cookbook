import { Hono } from 'hono';

import { requireScreen, type AdminEnv } from '../auth';
import { render, type AdminDeps } from '../page';
import { PageHeader } from '../ui';

/** Creator claims. Pages under /admin/claims, its JSON API under /admin/v1. */
export function claimsRoutes({ db }: AdminDeps) {
  const r = new Hono<AdminEnv>();
  r.use('/admin/claims', requireScreen('claims'));
  r.use('/admin/claims/*', requireScreen('claims'));

  r.get('/admin/claims', (c) =>
    render(c, db, 'claims', 'Creator claims', <PageHeader title="Creator" italic="claims" sub="Coming up" />),
  );
  return r;
}
