import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from './app';
import { openDb } from './db';

function setup() {
  const db = openDb(':memory:');
  const sent: { to: string; text: string }[] = [];
  const app = createApp({
    db,
    sendEmail: async (to, _subject, text) => {
      sent.push({ to, text });
    },
  });
  const post = async (path: string, body: unknown) => {
    const res = await app.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  };
  const plan = async (token: string) => {
    const res = await app.request('/plan', { headers: { Authorization: `Bearer ${token}` } });
    return ((await res.json()) as { plan: { premium: boolean; importLimit: number | null } }).plan;
  };
  return { db, sent, post, plan };
}

describe('the App Review demo account', () => {
  beforeEach(() => {
    process.env.DS_REVIEW_EMAIL = 'Review@DinnerShelf.com';
    process.env.DS_REVIEW_CODE = '424242';
  });
  afterEach(() => {
    delete process.env.DS_REVIEW_EMAIL;
    delete process.env.DS_REVIEW_CODE;
  });

  it('signs in with the fixed code, again and again, with no email sent', async () => {
    const { post, sent } = setup();
    for (let i = 0; i < 3; i++) {
      // Asking again straight away isn't "too soon" for this address.
      const start = await post('/auth/email/start', { email: ' review@dinnershelf.com ' });
      expect(start).toMatchObject({ status: 200, json: { ok: true, email: 'review@dinnershelf.com' } });
      expect(start.json.devCode).toBeUndefined();
      const done = await post('/auth/email/verify', { email: 'review@dinnershelf.com', code: '424242' });
      expect(done.json.ok).toBe(true);
    }
    expect(sent).toEqual([]);
  });

  it('refuses a wrong code', async () => {
    const { post } = setup();
    const res = await post('/auth/email/verify', { email: 'review@dinnershelf.com', code: '000000' });
    expect(res).toMatchObject({ status: 400, json: { ok: false, error: 'wrong_code' } });
  });

  it('comes with Premium, so AI is never limited', async () => {
    const { post, plan, db } = setup();
    const done = await post('/auth/email/verify', { email: 'review@dinnershelf.com', code: '424242' });
    const token = done.json.token as string;
    expect(await plan(token)).toMatchObject({ premium: true, importLimit: null });
    const sub = db.prepare('SELECT promo, cancel_at_period_end FROM subscriptions').get();
    expect(sub).toEqual({ promo: 1, cancel_at_period_end: 1 });
    // Signing in again keeps the one gift.
    await post('/auth/email/verify', { email: 'review@dinnershelf.com', code: '424242' });
    expect((db.prepare('SELECT count(*) AS n FROM subscriptions').get() as { n: number }).n).toBe(1);
  });

  it('leaves everyone else on emailed codes', async () => {
    const { post, sent, plan } = setup();
    expect((await post('/auth/email/start', { email: 'cook@example.com' })).status).toBe(200);
    expect(sent).toHaveLength(1);
    expect((await post('/auth/email/verify', { email: 'cook@example.com', code: '424242' })).json.ok).toBe(false);
    const code = sent[0].text.match(/\b(\d{6})\b/)![1];
    const done = await post('/auth/email/verify', { email: 'cook@example.com', code });
    expect((await plan(done.json.token as string)).premium).toBe(false);
  });

  it('is off without both settings', async () => {
    delete process.env.DS_REVIEW_CODE;
    const { post, sent } = setup();
    await post('/auth/email/start', { email: 'review@dinnershelf.com' });
    expect(sent).toHaveLength(1);
    expect((await post('/auth/email/verify', { email: 'review@dinnershelf.com', code: '424242' })).json.ok).toBe(false);
  });
});
