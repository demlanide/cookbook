import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';

import { createRemoteJWKSet, jwtVerify } from 'jose';

import { config, reviewAccount } from './config';
import { nowIso, type Db } from './db';

export type User = { id: string; email: string | null; name: string | null; hasApple: boolean };

type UserRow = { id: string; email: string | null; apple_sub: string | null; google_sub?: string | null; name: string | null };

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const toUser = (r: UserRow): User => ({ id: r.id, email: r.email, name: r.name, hasApple: r.apple_sub !== null });

export const CODE_TTL_MS = 10 * 60_000;
export const RESEND_AFTER_MS = 30_000;
export const MAX_ATTEMPTS = 5;

/** A 6-digit code to email, and what's stored instead of it. */
export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
export const hashCode = (email: string, code: string) => sha256(`${email}:${code.trim()}`);
export const codeMatches = (hash: string, email: string, code: string) => safeEqual(hash, hashCode(email, code));
/** A code went to this address less than RESEND_AFTER_MS ago. */
export const sentTooSoon = (sentAt: string | null | undefined, now = Date.now()) =>
  !!sentAt && now - Date.parse(sentAt) < RESEND_AFTER_MS;

export class AuthError extends Error {
  constructor(
    readonly code: 'invalid_email' | 'too_soon' | 'wrong_code' | 'expired' | 'invalid_token',
    message: string,
  ) {
    super(message);
  }
}

export function normalizeEmail(raw: string): string {
  const email = raw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new AuthError('invalid_email', 'That doesn’t look like an email address');
  }
  return email;
}

/** The App Review demo address, when sign-in is for it (see reviewAccount). */
export function isReviewEmail(email: string): boolean {
  return reviewAccount()?.email === email;
}

/**
 * Creates a 6-digit code for the address and returns it for sending. The App Review address gets
 * no code (null): it signs in with its fixed one, and nothing is emailed.
 */
export function startEmailSignIn(db: Db, rawEmail: string, now = Date.now()): { email: string; code: string | null } {
  const email = normalizeEmail(rawEmail);
  if (isReviewEmail(email)) return { email, code: null };
  const prev = db.prepare('SELECT sent_at FROM email_codes WHERE email = ?').get(email) as
    { sent_at: string } | undefined;
  if (sentTooSoon(prev?.sent_at, now)) {
    throw new AuthError('too_soon', 'We just sent a code. Wait a few seconds before asking for another.');
  }
  const code = newCode();
  db.prepare(
    `INSERT INTO email_codes (email, code_hash, sent_at, expires_at, attempts) VALUES (?, ?, ?, ?, 0)
     ON CONFLICT (email) DO UPDATE SET code_hash = excluded.code_hash, sent_at = excluded.sent_at,
       expires_at = excluded.expires_at, attempts = 0`,
  ).run(email, hashCode(email, code), new Date(now).toISOString(), new Date(now + CODE_TTL_MS).toISOString());
  return { email, code };
}

/** Wrong tries at the App Review code: a fixed code can be guessed, so ten an hour, then a pause. */
const reviewMisses = { n: 0, since: 0 };
const REVIEW_TRIES = 10;
const REVIEW_WINDOW_MS = 60 * 60_000;

/** Checks the code and signs in, creating the account on first use. */
export function finishEmailSignIn(db: Db, rawEmail: string, code: string, now = Date.now()) {
  const email = normalizeEmail(rawEmail);
  const review = reviewAccount();
  if (review && review.email === email) {
    if (now - reviewMisses.since > REVIEW_WINDOW_MS) Object.assign(reviewMisses, { n: 0, since: now });
    if (reviewMisses.n >= REVIEW_TRIES) {
      throw new AuthError('expired', 'Too many wrong codes. Try again in an hour.');
    }
    if (!safeEqual(sha256(review.code), sha256(code.trim()))) {
      reviewMisses.n++;
      throw new AuthError('wrong_code', 'That code isn’t right.');
    }
    return signInByEmail(db, email);
  }
  const row = db.prepare('SELECT * FROM email_codes WHERE email = ?').get(email) as
    { code_hash: string; expires_at: string; attempts: number } | undefined;
  if (!row || Date.parse(row.expires_at) < now || row.attempts >= MAX_ATTEMPTS) {
    throw new AuthError('expired', 'That code has expired. Ask for a new one.');
  }
  if (!codeMatches(row.code_hash, email, code)) {
    db.prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE email = ?').run(email);
    throw new AuthError('wrong_code', 'That code isn’t right. Check the latest email from Dinner Shelf.');
  }
  db.prepare('DELETE FROM email_codes WHERE email = ?').run(email);
  return signInByEmail(db, email);
}

function signInByEmail(db: Db, email: string) {
  let user = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
  if (!user) {
    user = { id: randomUUID(), email, apple_sub: null, name: null };
    db.prepare('INSERT INTO users (id, email, name, created_at) VALUES (?, ?, NULL, ?)').run(user.id, email, nowIso());
  }
  return { user: toUser(user), token: createSession(db, user.id) };
}

export type AppleIdentity = { sub: string; email: string | null };

const appleKeys = createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'));

/** Verifies an identity token from Sign in with Apple on the phone. */
export async function verifyAppleToken(identityToken: string): Promise<AppleIdentity> {
  try {
    const { payload } = await jwtVerify(identityToken, appleKeys, {
      issuer: 'https://appleid.apple.com',
      audience: config.appleBundleId,
    });
    if (typeof payload.sub !== 'string') throw new Error('no subject');
    return { sub: payload.sub, email: typeof payload.email === 'string' ? payload.email.toLowerCase() : null };
  } catch (err) {
    throw new AuthError('invalid_token', `Apple sign-in could not be verified: ${(err as Error).message}`);
  }
}

/** Signs in with an Apple identity. Apple only sends the name on the very first sign-in. */
export function appleSignIn(db: Db, identity: AppleIdentity, name: string | null) {
  let user = db.prepare('SELECT * FROM users WHERE apple_sub = ?').get(identity.sub) as UserRow | undefined;
  if (!user && identity.email) {
    // Same person signed in by email before: link the accounts.
    user = db.prepare('SELECT * FROM users WHERE email = ? AND apple_sub IS NULL').get(identity.email) as
      UserRow | undefined;
    if (user) {
      db.prepare('UPDATE users SET apple_sub = ?, name = coalesce(name, ?) WHERE id = ?').run(
        identity.sub,
        name,
        user.id,
      );
      user = { ...user, apple_sub: identity.sub, name: user.name ?? name };
    }
  }
  if (!user) {
    user = { id: randomUUID(), email: identity.email, apple_sub: identity.sub, name };
    db.prepare('INSERT INTO users (id, email, apple_sub, name, created_at) VALUES (?, ?, ?, ?, ?)').run(
      user.id,
      user.email,
      user.apple_sub,
      user.name,
      nowIso(),
    );
  }
  return { user: toUser(user), token: createSession(db, user.id) };
}

export type GoogleIdentity = { sub: string; email: string | null; name: string | null };

const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

/** Verifies an ID token from Sign in with Google on the phone, issued for one of our OAuth clients. */
export async function verifyGoogleToken(idToken: string): Promise<GoogleIdentity> {
  try {
    if (!config.googleClientIds.length) throw new Error('Google sign-in is not set up');
    const { payload } = await jwtVerify(idToken, googleKeys, {
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: config.googleClientIds,
    });
    if (typeof payload.sub !== 'string') throw new Error('no subject');
    // Only an address Google checked can link to an existing account.
    const email = payload.email_verified === true && typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
    return { sub: payload.sub, email, name: typeof payload.name === 'string' ? payload.name : null };
  } catch (err) {
    throw new AuthError('invalid_token', `Google sign-in could not be verified: ${(err as Error).message}`);
  }
}

/** Signs in with a Google identity; the same verified address signed in another way is the same account. */
export function googleSignIn(db: Db, identity: GoogleIdentity) {
  let user = db.prepare('SELECT * FROM users WHERE google_sub = ?').get(identity.sub) as UserRow | undefined;
  if (!user && identity.email) {
    user = db.prepare('SELECT * FROM users WHERE email = ? AND google_sub IS NULL').get(identity.email) as
      UserRow | undefined;
    if (user) {
      db.prepare('UPDATE users SET google_sub = ?, name = coalesce(name, ?) WHERE id = ?').run(
        identity.sub,
        identity.name,
        user.id,
      );
      user = { ...user, google_sub: identity.sub, name: user.name ?? identity.name };
    }
  }
  if (!user) {
    user = { id: randomUUID(), email: identity.email, apple_sub: null, google_sub: identity.sub, name: identity.name };
    db.prepare('INSERT INTO users (id, email, google_sub, name, created_at) VALUES (?, ?, ?, ?, ?)').run(
      user.id,
      user.email,
      identity.sub,
      user.name,
      nowIso(),
    );
  }
  return { user: toUser(user), token: createSession(db, user.id) };
}

function createSession(db: Db, userId: string): string {
  const token = randomBytes(32).toString('base64url');
  const at = nowIso();
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_used_at) VALUES (?, ?, ?, ?)').run(
    sha256(token),
    userId,
    at,
    at,
  );
  return token;
}

/** The signed-in user for a bearer token, or null. */
export function userForToken(db: Db, token: string | undefined): User | null {
  if (!token) return null;
  const hash = sha256(token);
  const row = db
    .prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?')
    .get(hash) as UserRow | undefined;
  if (!row) return null;
  db.prepare('UPDATE sessions SET last_used_at = ? WHERE token_hash = ?').run(nowIso(), hash);
  return toUser(row);
}

export function signOut(db: Db, token: string) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

/** Deletes the account and everything stored for it. */
export function deleteUser(db: Db, userId: string) {
  const subject = `user:${userId}`;
  db.transaction(() => {
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    db.prepare('DELETE FROM product_reads WHERE subject = ?').run(subject);
    db.prepare('DELETE FROM products WHERE subject = ? AND shared = 0').run(subject);
    // A label's numbers say nothing about the person: they stay, no longer tied to them.
    db.prepare('UPDATE products SET subject = ? WHERE subject = ?').run(`gone:${randomUUID()}`, subject);
  })();
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
