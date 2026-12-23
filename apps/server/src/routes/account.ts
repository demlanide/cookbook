import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';

import {
  appleSignIn,
  AuthError,
  deleteUser,
  finishEmailSignIn,
  isReviewEmail,
  signOut,
  startEmailSignIn,
  userForToken,
  verifyAppleToken,
  googleSignIn,
  verifyGoogleToken,
  type GoogleIdentity,
  type AppleIdentity,
  type User,
} from '../auth';
import type { Db } from '../db';
import { ensureGiftPremium, mergeDeviceUsage } from '../plan';
import { emailConfigured, signInEmail, type SendEmail } from '../email';
import { appLanguage } from '../languages';

export type Env = { Variables: { user: User; token: string } };

export function bearer(c: Context): string | undefined {
  return c.req.header('Authorization')?.match(/^Bearer (\S+)$/)?.[1];
}

/** Rejects requests without a valid session; puts the user on the context. */
export function requireUser(db: Db) {
  return createMiddleware<Env>(async (c, next) => {
    const token = bearer(c);
    const user = userForToken(db, token);
    if (!user || !token) return c.json({ ok: false, error: 'signed_out', message: 'Sign in again' }, 401);
    // "Last active" for the admin's users table; written at most every 10 minutes.
    const now = new Date();
    db.prepare(
      'UPDATE users SET last_active_at = ? WHERE id = ? AND (last_active_at IS NULL OR last_active_at < ?)',
    ).run(now.toISOString(), user.id, new Date(now.getTime() - 600_000).toISOString());
    c.set('user', user);
    c.set('token', token);
    await next();
  });
}

export type AccountDeps = {
  db: Db;
  sendEmail: SendEmail;
  verifyApple?: (identityToken: string) => Promise<AppleIdentity>;
  verifyGoogle?: (idToken: string) => Promise<GoogleIdentity>;
  /** Ends what the account pays for before it goes. Throwing stops the deletion. */
  beforeDeleteUser?: (userId: string) => Promise<void>;
  /** Removes files kept for the user (synced photos). */
  onDeleteUser?: (userId: string) => void;
};

const EmailStart = z.object({ email: z.string().max(300) });
const EmailVerify = z.object({ email: z.string().max(300), code: z.string().max(20) });
const Google = z.object({ idToken: z.string().min(20).max(8000) });

const Apple = z.object({
  identityToken: z.string().min(20).max(8000),
  name: z.string().max(200).nullable().optional(),
});

/** Sign-in by emailed code or with Apple; the session is a bearer token kept in the iPhone keychain. */
export function accountRoutes({
  db,
  sendEmail,
  verifyApple = verifyAppleToken,
  verifyGoogle = verifyGoogleToken,
  beforeDeleteUser,
  onDeleteUser,
}: AccountDeps) {
  const r = new Hono<Env>();
  const authFail = (c: Context, err: unknown) => {
    if (err instanceof AuthError) return c.json({ ok: false, error: err.code, message: err.message }, 400);
    throw err;
  };

  r.post('/auth/email/start', async (c) => {
    const body = EmailStart.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, error: 'invalid_email', message: 'Send { email }' }, 400);
    try {
      const { email, code } = startEmailSignIn(db, body.data.email);
      // The App Review demo address signs in with its fixed code; nothing to send.
      if (code === null) return c.json({ ok: true, email });
      const mail = signInEmail(code, appLanguage(c));
      await sendEmail(email, mail.subject, mail.text);
      // Local development with no mail provider: hand the code to the app so it fills itself in.
      // Never on a production server.
      const devCode = !emailConfigured() && process.env.NODE_ENV !== 'production' ? code : undefined;
      return c.json({ ok: true, email, devCode });
    } catch (err) {
      return authFail(c, err);
    }
  });

  r.post('/auth/email/verify', async (c) => {
    const body = EmailVerify.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, error: 'wrong_code', message: 'Send { email, code }' }, 400);
    try {
      const result = finishEmailSignIn(db, body.data.email, body.data.code);
      mergeDeviceUsage(db, c.req.header('x-ds-device'), result.user.id);
      // App Review sees the paid app without paying.
      if (result.user.email && isReviewEmail(result.user.email)) ensureGiftPremium(db, result.user.id);
      return c.json({ ok: true, ...result });
    } catch (err) {
      return authFail(c, err);
    }
  });

  r.post('/auth/apple', async (c) => {
    const body = Apple.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, error: 'invalid_token', message: 'Send { identityToken }' }, 400);
    try {
      const identity = await verifyApple(body.data.identityToken);
      const result = appleSignIn(db, identity, body.data.name?.trim() || null);
      mergeDeviceUsage(db, c.req.header('x-ds-device'), result.user.id);
      return c.json({ ok: true, ...result });
    } catch (err) {
      return authFail(c, err);
    }
  });

  /** Sign in with Google (Android). */
  r.post('/auth/google', async (c) => {
    const body = Google.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, error: 'invalid_token', message: 'Send { idToken }' }, 400);
    try {
      const result = googleSignIn(db, await verifyGoogle(body.data.idToken));
      mergeDeviceUsage(db, c.req.header('x-ds-device'), result.user.id);
      return c.json({ ok: true, ...result });
    } catch (err) {
      return authFail(c, err);
    }
  });

  r.get('/me', requireUser(db), (c) => c.json({ ok: true, user: c.get('user') }));

  r.post('/auth/signout', requireUser(db), (c) => {
    signOut(db, c.get('token'));
    return c.json({ ok: true });
  });

  /** App Store rule: people can delete their account from inside the app. */
  r.delete('/me', requireUser(db), async (c) => {
    try {
      await beforeDeleteUser?.(c.get('user').id);
    } catch (err) {
      console.error('cancel before delete failed', err);
      return c.json({ ok: false, message: 'Couldn’t cancel your subscription. Try again.' }, 502);
    }
    deleteUser(db, c.get('user').id);
    onDeleteUser?.(c.get('user').id);
    return c.json({ ok: true });
  });

  return r;
}
