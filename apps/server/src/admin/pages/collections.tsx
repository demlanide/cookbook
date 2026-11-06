import { Hono } from 'hono';

import { requireScreen, type AdminEnv } from '../auth';
import { render, type AdminDeps } from '../page';
import { PageHeader } from '../ui';

/** Collections & ranking. Pages under /admin/collections, its JSON API under /admin/v1. */
export function collectionsRoutes({ db }: AdminDeps) {
  const r = new Hono<AdminEnv>();
  r.use('/admin/collections', requireScreen('collections'));
  r.use('/admin/collections/*', requireScreen('collections'));

  r.get('/admin/collections', (c) =>
    render(
      c,
      db,
      'collections',
      'Collections & ranking',
      <PageHeader title="Collections &" italic="ranking" sub="Coming up" />,
    ),
  );
  return r;
}
