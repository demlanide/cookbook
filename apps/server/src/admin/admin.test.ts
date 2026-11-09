import { describe, expect, it } from 'vitest';

import { createApp } from '../app';
import { openDb } from '../db';

import { bootstrapOwner, createAdmin } from './auth';

export function adminSetup() {
  const db = openDb(':memory:');
  createAdmin(db, { email: 'owner@dinnershelf.com', name: 'Alex', role: 'owner', password: 'correct horse battery' });
  createAdmin(db, { email: 'analyst@dinnershelf.com', name: 'Sam', role: 'analyst', password: 'numbers only please' });
  const app = createApp({ db, adminToken: 'legacy-token', fetchCover: async () => null });
  /** Signs in and returns a fetch that carries the session cookie. */
  const as = async (password: string) => {
    const res = await app.request('/admin/login', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ password }).toString(),
    });
    const cookie = res.headers.get('set-cookie')?.split(';')[0] ?? '';
    return {
      res,
      get: (path: string) => app.request(path, { headers: { cookie } }),
      post: (path: string, form: Record<string, string> = {}, headers: Record<string, string> = {}) =>
        app.request(path, {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/x-www-form-urlencoded', ...headers },
          body: new URLSearchParams(form).toString(),
        }),
    };
  };
  return { db, app, as };
}

describe('admin sign-in and roles', () => {
  it('signs in with a password and opens the first screen of the role', async () => {
    const { as } = adminSetup();
    const owner = await as('correct horse battery');
    expect(owner.res.headers.get('location')).toBe('/admin');
    expect((await owner.get('/admin')).headers.get('location')).toBe('/admin/landing');
    const page = await owner.get('/admin/claims');
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('Creator claims');
  });

  it('refuses a wrong password and pages without a session', async () => {
    const { app, as } = adminSetup();
    expect((await as('wrong password!!')).res.headers.get('location')).toBe('/admin/login?err=wrong');
    expect((await app.request('/admin/recipes')).headers.get('location')).toBe('/admin/login');
    expect((await app.request('/admin/v1/recipes')).status).toBe(401);
  });

  it('keeps each role to its screens', async () => {
    const { as } = adminSetup();
    const analyst = await as('numbers only please');
    expect((await analyst.get('/admin/landing')).status).toBe(200);
    expect((await analyst.get('/admin/claims')).status).toBe(403);
    const menu = await (await analyst.get('/admin/users')).text();
    expect(menu).not.toContain('Creator claims');
  });

  it('refuses changes posted from another site', async () => {
    const { as } = adminSetup();
    const owner = await as('correct horse battery');
    const res = await owner.post('/admin/logout', {}, { origin: 'https://evil.example' });
    expect(res.status).toBe(403);
  });

  it('accepts changes from its own site behind an https proxy', async () => {
    const { as } = adminSetup();
    const owner = await as('correct horse battery');
    // The server itself is reached over http://localhost; the browser's Origin is https.
    const res = await owner.post('/admin/logout', {}, { origin: 'https://localhost' });
    expect(res.status).not.toBe(403);
  });

  it('asks for the password alone and knows the admin by it', async () => {
    const { app, as } = adminSetup();
    const form = await (await app.request('/admin/login')).text();
    expect(form).toContain('name="password"');
    expect(form).not.toContain('name="email"');
    // The analyst's password signs in the analyst, not the owner.
    const analyst = await as('numbers only please');
    expect((await analyst.get('/admin')).headers.get('location')).toBe('/admin/landing');
    expect((await analyst.get('/admin/claims')).status).toBe(403);
  });

  it('never gives two admins the same password', () => {
    const { db } = adminSetup();
    expect(() => createAdmin(db, { name: 'Copy', role: 'editor', password: 'correct horse battery' })).toThrow(
      /already has this password/,
    );
  });

  it('creates the first owner from a password alone', () => {
    const db = openDb(':memory:');
    bootstrapOwner(db, { DS_ADMIN_PASSWORD: 'just the password' });
    expect(db.prepare('SELECT name, role FROM admin_users').all()).toEqual([{ name: 'Owner', role: 'owner' }]);
  });

  it('stops guessing after 10 wrong tries from one address', async () => {
    const { app } = adminSetup();
    const tryWith = (password: string) =>
      app.request('/admin/login', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '203.0.113.9' },
        body: new URLSearchParams({ password }).toString(),
      });
    for (let i = 0; i < 10; i++) await tryWith(`guess number ${i}`);
    const res = await tryWith('correct horse battery');
    expect(res.headers.get('location')).toBe('/admin/login?err=slow');
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('still answers the old token routes', async () => {
    const { app } = adminSetup();
    const res = await app.request('/admin/creator-requests', { headers: { authorization: 'Bearer legacy-token' } });
    expect(res.status).toBe(200);
  });
});
