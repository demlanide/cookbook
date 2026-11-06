import { describe, expect, it } from 'vitest';

import { createApp } from '../app';
import { openDb } from '../db';

import { createAdmin } from './auth';

export function adminSetup() {
  const db = openDb(':memory:');
  createAdmin(db, { email: 'owner@dinnershelf.com', name: 'Alex', role: 'owner', password: 'correct horse battery' });
  createAdmin(db, { email: 'analyst@dinnershelf.com', name: 'Sam', role: 'analyst', password: 'numbers only please' });
  const app = createApp({ db, adminToken: 'legacy-token', fetchCover: async () => null });
  /** Signs in and returns a fetch that carries the session cookie. */
  const as = async (email: string, password: string) => {
    const res = await app.request('/admin/login', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ email, password }).toString(),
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
    const owner = await as('owner@dinnershelf.com', 'correct horse battery');
    expect(owner.res.headers.get('location')).toBe('/admin');
    expect((await owner.get('/admin')).headers.get('location')).toBe('/admin/landing');
    const page = await owner.get('/admin/claims');
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('Creator claims');
  });

  it('refuses a wrong password and pages without a session', async () => {
    const { app, as } = adminSetup();
    expect((await as('owner@dinnershelf.com', 'wrong password!!')).res.headers.get('location')).toBe(
      '/admin/login?err=1',
    );
    expect((await app.request('/admin/recipes')).headers.get('location')).toBe('/admin/login');
    expect((await app.request('/admin/v1/recipes')).status).toBe(401);
  });

  it('keeps each role to its screens', async () => {
    const { as } = adminSetup();
    const analyst = await as('analyst@dinnershelf.com', 'numbers only please');
    expect((await analyst.get('/admin/landing')).status).toBe(200);
    expect((await analyst.get('/admin/claims')).status).toBe(403);
    const menu = await (await analyst.get('/admin/users')).text();
    expect(menu).not.toContain('Creator claims');
  });

  it('refuses changes posted from another site', async () => {
    const { as } = adminSetup();
    const owner = await as('owner@dinnershelf.com', 'correct horse battery');
    const res = await owner.post('/admin/logout', {}, { origin: 'https://evil.example' });
    expect(res.status).toBe(403);
  });

  it('still answers the old token routes', async () => {
    const { app } = adminSetup();
    const res = await app.request('/admin/creator-requests', { headers: { authorization: 'Bearer legacy-token' } });
    expect(res.status).toBe(200);
  });
});
