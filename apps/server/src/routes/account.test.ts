import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../app';
import { openDb } from '../db';

function setup() {
  const db = openDb(':memory:');
  const sent: { to: string; text: string }[] = [];
  const app = createApp({
    db,
    sendEmail: async (to, _subject, text) => {
      sent.push({ to, text });
    },
    verifyApple: vi.fn(async (token: string) => {
      if (token !== 'good-apple-token-1234567890')
        throw new (await import('../auth')).AuthError('invalid_token', 'bad');
      return { sub: 'apple-sub-1', email: 'cook@example.com' };
    }),
    verifyGoogle: vi.fn(async (token: string) => {
      if (token !== 'good-google-token-1234567890')
        throw new (await import('../auth')).AuthError('invalid_token', 'bad');
      return { sub: 'google-sub-1', email: 'cook@example.com', name: 'Cook' };
    }),
  });
  const post = (path: string, body: unknown, token?: string) =>
    app.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  const codeIn = (text: string) => text.match(/\b(\d{6})\b/)![1];
  return { app, db, sent, post, codeIn };
}

describe('accounts', () => {
  it('signs in with an emailed code and creates the account once', async () => {
    const { app, sent, post, codeIn } = setup();
    expect((await post('/auth/email/start', { email: ' Cook@Example.com ' })).status).toBe(200);
    expect(sent[0].to).toBe('cook@example.com');

    const wrong = await post('/auth/email/verify', {
      email: 'cook@example.com',
      code: '000000' === codeIn(sent[0].text) ? '111111' : '000000',
    });
    expect(((await wrong.json()) as { error: string }).error).toBe('wrong_code');

    const ok = (await (
      await post('/auth/email/verify', { email: 'cook@example.com', code: codeIn(sent[0].text) })
    ).json()) as {
      token: string;
      user: { id: string; email: string };
    };
    expect(ok.user.email).toBe('cook@example.com');

    const me = await app.request('/me', { headers: { Authorization: `Bearer ${ok.token}` } });
    expect(((await me.json()) as { user: { id: string } }).user.id).toBe(ok.user.id);

    // The code is single use.
    const again = await post('/auth/email/verify', { email: 'cook@example.com', code: codeIn(sent[0].text) });
    expect(((await again.json()) as { error: string }).error).toBe('expired');
  });

  it('refuses a resend within 30 seconds and bad addresses', async () => {
    const { post } = setup();
    await post('/auth/email/start', { email: 'a@b.co' });
    expect(((await (await post('/auth/email/start', { email: 'a@b.co' })).json()) as { error: string }).error).toBe(
      'too_soon',
    );
    expect(((await (await post('/auth/email/start', { email: 'nope' })).json()) as { error: string }).error).toBe(
      'invalid_email',
    );
  });

  it('locks a code after five wrong tries', async () => {
    const { post, sent, codeIn } = setup();
    await post('/auth/email/start', { email: 'a@b.co' });
    const right = codeIn(sent[0].text);
    const wrong = right === '123456' ? '654321' : '123456';
    for (let i = 0; i < 5; i++) await post('/auth/email/verify', { email: 'a@b.co', code: wrong });
    const res = await post('/auth/email/verify', { email: 'a@b.co', code: right });
    expect(((await res.json()) as { error: string }).error).toBe('expired');
  });

  it('links Sign in with Apple to an email account with the same address', async () => {
    const { post, sent, codeIn } = setup();
    await post('/auth/email/start', { email: 'cook@example.com' });
    const byEmail = (await (
      await post('/auth/email/verify', { email: 'cook@example.com', code: codeIn(sent[0].text) })
    ).json()) as {
      user: { id: string };
    };
    const byApple = (await (
      await post('/auth/apple', { identityToken: 'good-apple-token-1234567890', name: 'Alex' })
    ).json()) as {
      user: { id: string; hasApple: boolean; name: string };
    };
    expect(byApple.user).toMatchObject({ id: byEmail.user.id, hasApple: true, name: 'Alex' });
    const bad = await post('/auth/apple', { identityToken: 'bad-apple-token-1234567890' });
    expect(bad.status).toBe(400);
  });

  it('signs in with Google, the same account as the verified email', async () => {
    const { post } = setup();
    type Auth = { user: { id: string; name: string | null }; token: string };
    const byGoogle = (await (await post('/auth/google', { idToken: 'good-google-token-1234567890' })).json()) as Auth;
    expect(byGoogle.user.name).toBe('Cook');
    const again = (await (await post('/auth/google', { idToken: 'good-google-token-1234567890' })).json()) as Auth;
    expect(again.user.id).toBe(byGoogle.user.id);
    const byApple = (await (await post('/auth/apple', { identityToken: 'good-apple-token-1234567890' })).json()) as Auth;
    expect(byApple.user.id).toBe(byGoogle.user.id);
    expect((await post('/auth/google', { idToken: 'bad-google-token-1234567890' })).status).toBe(400);
  });

  it('signs out and deletes the account', async () => {
    const { app, post, db } = setup();
    const { token } = (await (await post('/auth/apple', { identityToken: 'good-apple-token-1234567890' })).json()) as {
      token: string;
    };
    const auth = { Authorization: `Bearer ${token}` };
    expect((await app.request('/me', { method: 'DELETE', headers: auth })).status).toBe(200);
    expect((await app.request('/me', { headers: auth })).status).toBe(401);
    expect(db.prepare('SELECT count(*) AS n FROM sessions').get()).toEqual({ n: 0 });
  });
});

describe('development sign-in', () => {
  it('returns the code only when no mail provider is set and not in production', async () => {
    const { post } = setup();
    const env = { key: process.env.AWS_ACCESS_KEY_ID, node: process.env.NODE_ENV };
    try {
      delete process.env.AWS_ACCESS_KEY_ID;
      process.env.NODE_ENV = 'development';
      const dev = (await (await post('/auth/email/start', { email: 'dev@x.co' })).json()) as { devCode?: string };
      expect(dev.devCode).toMatch(/^\d{6}$/);

      process.env.NODE_ENV = 'production';
      const prod = (await (await post('/auth/email/start', { email: 'prod@x.co' })).json()) as { devCode?: string };
      expect(prod.devCode).toBeUndefined();
    } finally {
      if (env.key === undefined) delete process.env.AWS_ACCESS_KEY_ID;
      else process.env.AWS_ACCESS_KEY_ID = env.key;
      process.env.NODE_ENV = env.node;
    }
  });
});
