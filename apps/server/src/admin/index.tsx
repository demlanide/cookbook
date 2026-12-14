import { readFileSync } from 'node:fs';

import { Hono } from 'hono';

import {
  bootstrapOwner,
  can,
  clientIp,
  forgetTries,
  logIn,
  logOut,
  noteWrongTry,
  requireAdmin,
  SCREENS,
  tooManyTries,
  type AdminEnv,
} from './auth';
import { startInboxPolling } from './inbox-data';
import type { AdminDeps } from './page';
import { claimsRoutes } from './pages/claims';
import { collectionsRoutes } from './pages/collections';
import { importRoutes } from './pages/import';
import { inboxRoutes } from './pages/inbox';
import { landingRoutes } from './pages/landing';
import { recipesRoutes } from './pages/recipes';
import { testersRoutes } from './pages/testers';
import { usersRoutes } from './pages/users';
import { backfillRcpIds } from './rcp';
import { C } from './ui';

const LOGO = readFileSync(new URL('./static/logo.svg', import.meta.url), 'utf8');

/**
 * The admin panel (admin.dinnershelf.com → this server under /admin): password sign-in, then the
 * six screens of the spec, the team inbox and the Android testers, each limited to the roles that may see it.
 */
export function adminApp(deps: AdminDeps) {
  const { db } = deps;
  bootstrapOwner(db);
  backfillRcpIds(db);
  startInboxPolling(db, deps.dataDir);
  const app = new Hono<AdminEnv>();

  app.get('/admin/static/logo.svg', (c) =>
    c.body(LOGO, 200, { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' }),
  );

  const LOGIN_ERRORS: Record<string, string> = {
    wrong: 'Wrong password',
    slow: 'Too many wrong tries. Wait 15 minutes and try again.',
  };
  app.get('/admin/login', (c) => c.html(<LoginPage error={LOGIN_ERRORS[c.req.query('err') ?? ''] ?? null} />));
  app.post('/admin/login', async (c) => {
    const ip = clientIp(c);
    if (tooManyTries(ip)) return c.redirect('/admin/login?err=slow');
    const form = await c.req.parseBody();
    const admin = logIn(db, c, String(form.password ?? ''));
    if (!admin) {
      noteWrongTry(ip);
      return c.redirect('/admin/login?err=wrong');
    }
    forgetTries(ip);
    return c.redirect('/admin');
  });

  // Everything else needs a signed-in admin. (The old token routes, /admin/creator-requests etc., guard themselves.)
  const guarded = requireAdmin(db);
  const legacy = /^\/admin\/(creator-requests|edits|discover)(\/|$)/;
  app.use('/admin', guarded);
  app.use('/admin/*', async (c, next) => {
    if (legacy.test(c.req.path) && c.req.header('authorization')) return next();
    return guarded(c, next);
  });

  app.post('/admin/logout', (c) => {
    logOut(db, c);
    return c.redirect('/admin/login');
  });

  app.get('/admin', (c) => {
    const first = SCREENS.find((s) => can(c.get('admin'), s));
    return first ? c.redirect(`/admin/${first}`) : c.text('No screens for your role.', 403);
  });

  for (const routes of [
    landingRoutes,
    usersRoutes,
    recipesRoutes,
    importRoutes,
    collectionsRoutes,
    claimsRoutes,
    inboxRoutes,
    testersRoutes,
  ]) {
    app.route('/', routes(deps));
  }
  return app;
}

function LoginPage({ error }: { error: string | null }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>Sign in · Dinner Shelf admin</title>
        <link rel="icon" href="/admin/static/logo.svg" type="image/svg+xml" />
        <link
          href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital,opsz,wght@0,6..96,500;1,6..96,500&family=Jost:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
        <style>{`body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:${C.side};font-family:Jost,system-ui,sans-serif;color:${C.ink}}
form{width:min(360px,calc(100vw - 32px));padding:32px;border-radius:24px;border:1px solid ${C.line};background:#fff;display:flex;flex-direction:column;gap:14px}
label{display:flex;flex-direction:column;gap:6px;font-size:13px;color:${C.muted}}
input{height:46px;padding:0 16px;border-radius:23px;border:1px solid ${C.border};font:inherit;font-size:15px;color:${C.ink};outline:0}
input:focus{border-color:${C.ink}}
button{height:50px;border:0;border-radius:25px;background:${C.ink};color:#fff;font:inherit;font-size:15px;font-weight:500;cursor:pointer}
h1{margin:0;font-family:'Bodoni Moda',serif;font-weight:500;font-size:30px}
.err{padding:10px 14px;border-radius:12px;background:${C.badBg};color:${C.bad};font-size:14px}`}</style>
      </head>
      <body>
        <form method="post" action="/admin/login">
          <img src="/admin/static/logo.svg" alt="" width="54" height="34" />
          <h1>
            Dinner Shelf <span style="font-style: italic">admin</span>
          </h1>
          {error ? (
            <div class="err" role="alert">
              {error}
            </div>
          ) : null}
          <label>
            Password
            <input name="password" type="password" autocomplete="current-password" required autofocus />
          </label>
          <button type="submit">Sign in</button>
        </form>
      </body>
    </html>
  );
}
