import { Hono } from 'hono';

import { requireScreen, type AdminEnv } from '../auth';
import { render, type AdminDeps } from '../page';
import { PageHeader } from '../ui';

/** Discover import. Pages under /admin/import, its JSON API under /admin/v1. */
export function importRoutes({ db }: AdminDeps) {
  const r = new Hono<AdminEnv>();
  r.use('/admin/import', requireScreen('import'));
  r.use('/admin/import/*', requireScreen('import'));

  r.get('/admin/import', (c) =>
    render(c, db, 'import', 'Discover import', <PageHeader title="Discover" italic="import" sub="Coming up" />),
  );
  return r;
}
