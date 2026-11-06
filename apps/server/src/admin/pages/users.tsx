import { Hono } from 'hono';

import { requireScreen, type AdminEnv } from '../auth';
import { render, type AdminDeps } from '../page';
import { PageHeader } from '../ui';

/** Users & revenue. Pages under /admin/users, its JSON API under /admin/v1. */
export function usersRoutes({ db }: AdminDeps) {
  const r = new Hono<AdminEnv>();
  r.use('/admin/users', requireScreen('users'));
  r.use('/admin/users/*', requireScreen('users'));

  r.get('/admin/users', (c) =>
    render(c, db, 'users', 'Users & revenue', <PageHeader title="Users &" italic="revenue" sub="Coming up" />),
  );
  return r;
}
