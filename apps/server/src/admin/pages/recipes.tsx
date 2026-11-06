import { Hono } from 'hono';

import { requireScreen, type AdminEnv } from '../auth';
import { render, type AdminDeps } from '../page';
import { PageHeader } from '../ui';

/** Recipes. Pages under /admin/recipes, its JSON API under /admin/v1. */
export function recipesRoutes({ db }: AdminDeps) {
  const r = new Hono<AdminEnv>();
  r.use('/admin/recipes', requireScreen('recipes'));
  r.use('/admin/recipes/*', requireScreen('recipes'));

  r.get('/admin/recipes', (c) =>
    render(c, db, 'recipes', 'Recipes', <PageHeader title="Recipe" italic="library" sub="Coming up" />),
  );
  return r;
}
