import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';

import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';

import { nowIso, type Db } from '../db';

/** Owner sees and changes everything; the others see their screens (spec, "Роли, доступ и журнал"). */
export const ROLES = ['owner', 'editor', 'support', 'analyst'] as const;
export type Role = (typeof ROLES)[number];

export const SCREENS = ['landing', 'users', 'recipes', 'import', 'collections', 'claims', 'inbox', 'testers'] as const;
export type Screen = (typeof SCREENS)[number];

/** What each role may open. */
export const CAN_SEE: Record<Role, readonly Screen[]> = {
  owner: SCREENS,
  editor: ['landing', 'recipes', 'import', 'collections'],
  support: ['users', 'recipes', 'claims', 'inbox', 'testers'],
  analyst: ['landing', 'users'],
};

/** What each role may change. Analysts change nothing; Support only claims, users, the inbox and testers. */
export const CAN_EDIT: Record<Role, readonly Screen[]> = {
  owner: SCREENS,
  editor: ['recipes', 'import', 'collections'],
  support: ['users', 'claims', 'inbox', 'testers'],
  analyst: [],
};

export type Admin = { id: string; email: string; name: string; role: Role };
export type AdminEnv = { Variables: { admin: Admin } };

const COOKIE = 'ds_admin';
const SESSION_DAYS = 14;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 32);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, keyHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !keyHex) return false;
  const key = scryptSync(password, Buffer.from(saltHex, 'hex'), 32);
  const want = Buffer.from(keyHex, 'hex');
  return want.length === key.length && timingSafeEqual(key, want);
}

/**
 * Admins sign in with a password alone, so the password is what tells them apart: it must be long
 * and unlike any other admin's. The email is only a contact, optional.
 */
export function createAdmin(db: Db, a: { email?: string | null; name: string; role: Role; password: string }): string {
  if (a.password.length < 10) throw new Error('Passwords need at least 10 characters');
  if (adminByPassword(db, a.password, true)) throw new Error('Another admin already has this password');
  const id = randomUUID();
  // The column is unique and required; without an email the admin's id stands in for it.
  const email = a.email?.trim().toLowerCase() || `${id}@admin`;
  db.prepare(
    'INSERT INTO admin_users (id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(id, email, a.name.trim(), a.role, hashPassword(a.password), nowIso());
  return id;
}

/** The first owner, from DS_ADMIN_PASSWORD (DS_ADMIN_NAME and DS_ADMIN_EMAIL optional), when there are no admins yet. */
export function bootstrapOwner(db: Db, env: Record<string, string | undefined> = process.env) {
  const n = (db.prepare('SELECT count(*) AS n FROM admin_users').get() as { n: number }).n;
  if (n > 0 || !env.DS_ADMIN_PASSWORD) return;
  createAdmin(db, {
    email: env.DS_ADMIN_EMAIL,
    name: env.DS_ADMIN_NAME ?? 'Owner',
    role: 'owner',
    password: env.DS_ADMIN_PASSWORD,
  });
}

/** The admin whose password this is. Checks every one, so the time doesn't say how far it got. */
function adminByPassword(db: Db, password: string, includeDisabled = false) {
  const rows = db
    .prepare(`SELECT * FROM admin_users ${includeDisabled ? '' : 'WHERE disabled = 0'}`)
    .all() as (Admin & { password_hash: string })[];
  let found: (typeof rows)[number] | undefined;
  for (const row of rows) if (verifyPassword(password, row.password_hash) && !found) found = row;
  return found;
}

const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

/** Checks the password; on success sets the session cookie. */
export function logIn(db: Db, c: Context, password: string): Admin | null {
  const row = password ? adminByPassword(db, password) : undefined;
  if (!row) return null;
  const token = randomBytes(32).toString('base64url');
  const at = nowIso();
  db.prepare('INSERT INTO admin_sessions (token_hash, admin_id, created_at, last_used_at) VALUES (?, ?, ?, ?)').run(
    hashToken(token),
    row.id,
    at,
    at,
  );
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: new URL(c.req.url).protocol === 'https:',
    path: '/admin',
    maxAge: SESSION_DAYS * 86_400,
  });
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

/**
 * With no email to go with it, a password could be guessed at faster, so each address gets
 * 10 wrong tries per 15 minutes.
 */
const TRIES = 10;
const TRIES_WINDOW_MS = 15 * 60_000;
const wrongTries = new Map<string, { n: number; since: number }>();

export function clientIp(c: Context): string {
  return (
    c.req.header('cf-connecting-ip') ??
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
    c.req.header('x-real-ip') ??
    'local'
  );
}

export function tooManyTries(ip: string, now = Date.now()): boolean {
  const t = wrongTries.get(ip);
  if (t && now - t.since > TRIES_WINDOW_MS) wrongTries.delete(ip);
  return (wrongTries.get(ip)?.n ?? 0) >= TRIES;
}

export function noteWrongTry(ip: string, now = Date.now()) {
  const t = wrongTries.get(ip);
  if (!t || now - t.since > TRIES_WINDOW_MS) wrongTries.set(ip, { n: 1, since: now });
  else t.n++;
  if (wrongTries.size > 10_000) wrongTries.clear();
}

export function forgetTries(ip: string) {
  wrongTries.delete(ip);
}

export function logOut(db: Db, c: Context) {
  const token = getCookie(c, COOKIE);
  if (token) db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(hashToken(token));
  deleteCookie(c, COOKIE, { path: '/admin' });
}

export function sessionAdmin(db: Db, c: Context): Admin | null {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT a.id, a.email, a.name, a.role, s.last_used_at FROM admin_sessions s JOIN admin_users a ON a.id = s.admin_id
       WHERE s.token_hash = ? AND a.disabled = 0`,
    )
    .get(hashToken(token)) as (Admin & { last_used_at: string }) | undefined;
  if (!row || Date.now() - Date.parse(row.last_used_at) > SESSION_DAYS * 86_400_000) return null;
  db.prepare('UPDATE admin_sessions SET last_used_at = ? WHERE token_hash = ?').run(nowIso(), hashToken(token));
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

function hostOf(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

/**
 * Signed in, or off to the login page (pages) / 401 (the JSON API under /admin/v1). Changes from
 * another site are refused: a non-GET request must come from this origin.
 */
export function requireAdmin(db: Db): MiddlewareHandler<AdminEnv> {
  return async (c, next) => {
    const admin = sessionAdmin(db, c);
    const api = c.req.path.startsWith('/admin/v1/');
    if (!admin) return api ? c.json({ ok: false, error: 'signed_out' }, 401) : c.redirect('/admin/login');
    if (c.req.method !== 'GET') {
      const origin = c.req.header('origin');
      // Host only: behind Caddy the server sees http:// while the browser's Origin says https://.
      if (origin && hostOf(origin) !== new URL(c.req.url).host) return c.json({ ok: false, error: 'bad_origin' }, 403);
    }
    c.set('admin', admin);
    await next();
  };
}

/** Screen access: `see` for reading, `edit` for changing. */
export function can(admin: Admin, screen: Screen, mode: 'see' | 'edit' = 'see'): boolean {
  return (mode === 'see' ? CAN_SEE : CAN_EDIT)[admin.role].includes(screen);
}

export function requireScreen(screen: Screen, mode: 'see' | 'edit' = 'see'): MiddlewareHandler<AdminEnv> {
  return async (c, next) => {
    if (!can(c.get('admin'), screen, mode)) {
      return c.req.path.startsWith('/admin/v1/')
        ? c.json({ ok: false, error: 'forbidden' }, 403)
        : c.text('Your role can’t open this screen.', 403);
    }
    await next();
  };
}
