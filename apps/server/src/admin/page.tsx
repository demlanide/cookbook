import type { Context } from 'hono';
import type { Child } from 'hono/jsx';

import type { Db } from '../db';
import type { ImportDeps } from '../import/pipeline';
import type { StripeLike } from '../routes/billing';

import type { AdminEnv, Screen } from './auth';
import { unreadThreads } from './inbox-data';
import { Layout } from './ui';

/** What every admin screen gets. */
export type AdminDeps = {
  db: Db;
  dataDir: string;
  importDeps: ImportDeps;
  stripe: StripeLike | null;
  /** Downloads a cover to keep (see covers.ts); tests pass a fake. */
  fetchCover?: import('../covers').FetchCover;
};

/** Counts on the side menu: open claims (new or in review), reported recipes, unread mail. */
export function navBadges(db: Db): Partial<Record<Screen, number>> {
  const open = (
    db.prepare(`SELECT count(*) AS n FROM creator_requests WHERE status IN ('new', 'pending', 'in_review')`).get() as {
      n: number;
    }
  ).n;
  // Recipes people reported in Discover that nobody has looked at yet.
  const reported = (
    db.prepare('SELECT count(DISTINCT recipe_id) AS n FROM discover_reports WHERE resolved_at IS NULL').get() as {
      n: number;
    }
  ).n;
  // Open conversations in the inbox with something nobody has read.
  const unread = unreadThreads(db);
  return {
    ...(open ? { claims: open } : {}),
    ...(reported ? { recipes: reported } : {}),
    ...(unread ? { inbox: unread } : {}),
  };
}

/** Renders a screen inside the admin shell. */
export function render(c: Context<AdminEnv>, db: Db, screen: Screen, title: string, body: Child) {
  return c.html(
    <Layout title={title} admin={c.get('admin')} current={screen} badges={navBadges(db)}>
      {body}
    </Layout>,
  );
}

/** A short message after a form post: `?ok=Saved` or `?err=…` on the redirect. */
export function flash(c: Context): Child {
  const ok = c.req.query('ok');
  const err = c.req.query('err');
  if (err) return <div class="flash bad">{err}</div>;
  if (ok) return <div class="flash">{ok}</div>;
  return null;
}

/** Redirect back with a flash message. */
export function back(c: Context, to: string, msg: { ok?: string; err?: string }) {
  const u = new URL(to, 'http://x');
  if (msg.ok) u.searchParams.set('ok', msg.ok);
  if (msg.err) u.searchParams.set('err', msg.err);
  return c.redirect(`${u.pathname}${u.search}`);
}
