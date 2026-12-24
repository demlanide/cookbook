import Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../app';
import { openDb, type Db } from '../db';
import { getPlan } from '../plan';
import type { StripeLike } from '../routes/billing';

import { createAdmin } from './auth';
import { funnelReport, maskEmail, shortId, stripeFee } from './users-stats';

const SECRET = 'whsec_test_secret';
const real = new Stripe('sk_test_dummy');
const unix = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

const U1 = '1a2b3c4d-0000-4000-8000-000000000001';
const U2 = '5e6f7a8b-0000-4000-8000-000000000002';
const U3 = '9c0d1e2f-0000-4000-8000-000000000003';

function setup() {
  const db = openDb(':memory:');
  createAdmin(db, { email: 'owner@dinnershelf.com', name: 'Alex', role: 'owner', password: 'correct horse battery' });
  createAdmin(db, { email: 'analyst@dinnershelf.com', name: 'Sam', role: 'analyst', password: 'numbers only please' });
  const user = db.prepare('INSERT INTO users (id, email, created_at, platform, last_active_at) VALUES (?, ?, ?, ?, ?)');
  user.run(U1, 'cook@example.com', daysAgo(20), 'ios', daysAgo(0));
  user.run(U2, 'maria.lopez@example.com', daysAgo(3), null, null);
  user.run(U3, 'old@example.com', daysAgo(200), 'ios', daysAgo(100));
  const rec = db.prepare(
    `INSERT INTO sync_records (user_id, kind, id, data, deleted, updated_at, version) VALUES (?, ?, ?, '{}', ?, 'x', 1)`,
  );
  rec.run(U2, 'recipes', 'r1', 0);
  rec.run(U2, 'recipes', 'r2', 0);
  rec.run(U2, 'recipes', 'r3', 1); // deleted, not counted
  rec.run(U2, 'meals', 'm1', 0);

  const stripe = {
    customers: { create: vi.fn(async () => ({ id: 'cus_1' })) },
    checkout: { sessions: { create: vi.fn(async () => ({ url: 'https://checkout.stripe.com/x' })) } },
    billingPortal: { sessions: { create: vi.fn(async () => ({ url: 'https://billing.stripe.com/x' })) } },
    subscriptions: { retrieve: vi.fn(), cancel: vi.fn(async () => ({})) },
    webhooks: real.webhooks,
  } as unknown as StripeLike & { subscriptions: { cancel: ReturnType<typeof vi.fn> } };
  const app = createApp({
    db,
    stripe,
    sendEmail: async () => {},
    fetchCover: async () => null,
    billing: { priceId: 'price_1', webhookSecret: SECRET, publicUrl: 'https://api.test' },
  });
  const webhook = (type: string, object: object) => {
    const payload = JSON.stringify({ id: `evt_${Math.random()}`, object: 'event', type, data: { object } });
    return app.request('/billing/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': real.webhooks.generateTestHeaderString({ payload, secret: SECRET }) },
      body: payload,
    });
  };
  const as = async (password: string) => {
    const res = await app.request('/admin/login', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ password }).toString(),
    });
    const cookie = res.headers.get('set-cookie')?.split(';')[0] ?? '';
    return {
      get: (path: string) => app.request(path, { headers: { cookie } }),
      json: async <T>(path: string) => (await app.request(path, { headers: { cookie } })).json() as Promise<T>,
      post: (path: string) =>
        app.request(path, {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
          body: '',
        }),
      del: (path: string) => app.request(path, { method: 'DELETE', headers: { cookie } }),
    };
  };
  return { db, app, stripe, webhook, as };
}

const sub = (over: Record<string, unknown> = {}) => ({
  id: 'sub_1',
  object: 'subscription',
  customer: 'cus_1',
  currency: 'usd',
  status: 'trialing',
  created: unix(daysAgo(9)),
  trial_start: unix(daysAgo(9)),
  trial_end: unix(daysAgo(2)),
  cancel_at_period_end: false,
  metadata: { userId: U1 },
  items: { data: [{ current_period_end: unix(daysAgo(-363)) }] },
  ...over,
});
const invoice = (id: string, at: string, over: Record<string, unknown> = {}) => ({
  id,
  object: 'invoice',
  customer: 'cus_1',
  currency: 'usd',
  amount_paid: 3999,
  amount_due: 3999,
  number: `DS-${id}`,
  created: unix(at),
  status_transitions: { paid_at: unix(at) },
  ...over,
});

const audits = (db: Db) =>
  db.prepare('SELECT action, object_id, before, after FROM audit_log ORDER BY id').all() as {
    action: string;
    object_id: string;
    before: string | null;
    after: string | null;
  }[];

/** A trial that turned into a paid year, then a failed renewal attempt and a refund. */
async function payingCustomer(webhook: ReturnType<typeof setup>['webhook']) {
  expect((await webhook('customer.subscription.created', sub())).status).toBe(200);
  await webhook('customer.subscription.updated', sub({ status: 'active' })); // trial start recorded once
  await webhook('invoice.paid', invoice('in_0', daysAgo(9), { amount_paid: 0, amount_due: 0 })); // the $0 trial invoice
  await webhook('invoice.paid', invoice('in_1', daysAgo(2)));
  await webhook('invoice.payment_failed', invoice('in_2', daysAgo(1)));
  await webhook('charge.refunded', {
    id: 'ch_1',
    object: 'charge',
    customer: 'cus_1',
    currency: 'usd',
    amount_refunded: 1000,
  });
}

describe('Stripe money movements', () => {
  it('records trials, payments, failures and refunds from the webhook', async () => {
    const { db, webhook } = setup();
    await payingCustomer(webhook);
    const rows = db.prepare('SELECT id, user_id, kind, status, amount_cents FROM transactions ORDER BY at, id').all();
    expect(rows).toEqual([
      { id: 'trial_sub_1', user_id: U1, kind: 'trial_start', status: 'trialing', amount_cents: 0 },
      { id: 'in_1', user_id: U1, kind: 'trial_converted', status: 'paid', amount_cents: 3999 },
      { id: 'in_2', user_id: U1, kind: 'renewal', status: 'failed', amount_cents: 3999 },
      { id: 're_ch_1', user_id: U1, kind: 'refund', status: 'refunded', amount_cents: -1000 },
    ]);
  });

  it('counts the funnel, revenue and the trial cohort', async () => {
    const { db, webhook } = setup();
    await payingCustomer(webhook);
    db.prepare(
      `INSERT INTO landing_daily (day, metric, dim1, dim2, value) VALUES (?, 'clicks', 'ios', 'hero', 40)`,
    ).run(daysAgo(1).slice(0, 10));
    const f = funnelReport(db, '30d');
    expect(f.steps.map((s) => [s.name, s.value])).toEqual([
      ['Store clicks', 40],
      ['Installs', null],
      ['Sign-ups', 2],
      ['Trial starts', 1],
      ['Paid', 1],
    ]);
    expect(f.steps[1].note).toContain('by store data');
    expect(f).toMatchObject({
      totalUsers: 3,
      newUsers: 2,
      paidSubscribers: 1,
      activeTrials: 0,
      trialCohort: { ended: 1, converted: 1 },
    });
    expect(f.arrCents).toBe(3999);
    expect(f.mrrCents).toBe(333);
    expect(f.monthlySubscribers).toBe(0);

    // A monthly subscriber counts at $8.99 a month.
    db.prepare(`UPDATE subscriptions SET interval = 'month' WHERE status = 'active'`).run();
    const m = funnelReport(db, '30d');
    expect(m).toMatchObject({ monthlySubscribers: 1, arrCents: 899 * 12, mrrCents: 899 });
    expect(f.revenue).toEqual({
      local: [],
      grossCents: 3999,
      refunds: 1,
      refundCents: 1000,
      feeCents: stripeFee(3999),
      proceedsCents: 3999 - stripeFee(3999) - 1000,
    });
    expect(stripeFee(3999)).toBe(146);
    expect(f.weeks).toHaveLength(12);
    expect(f.weeks.reduce((s, w) => s + w.paid, 0)).toBe(1);
  });
});

describe('admin users screen', () => {
  it('lists users with plans, recipes and masked emails; search and plan filter', async () => {
    const { webhook, as } = setup();
    await webhook('customer.subscription.created', sub({ trial_end: unix(daysAgo(-5)) }));
    const owner = await as('correct horse battery');
    const html = await (await owner.get('/admin/users')).text();
    expect(html).toContain('Conversion funnel');
    expect(html).toContain('All · 3');
    expect(html).toContain('Trial · 1');
    expect(html).toContain('m***z@example.com');
    expect(html).not.toContain('maria.lopez@example.com');

    type List = {
      total: number;
      users: { id: string; email: string; plan: string; recipes: number; shortId: string }[];
    };
    const all = await owner.json<List>('/admin/v1/users');
    expect(all.total).toBe(3);
    expect(all.users.find((u) => u.id === U2)).toMatchObject({ recipes: 2, plan: 'free', email: 'm***z@example.com' });
    expect((await owner.json<List>('/admin/v1/users?plan=trial')).users.map((u) => u.id)).toEqual([U1]);
    expect((await owner.json<List>('/admin/v1/users?q=maria')).users.map((u) => u.id)).toEqual([U2]);
    expect((await owner.json<List>(`/admin/v1/users?q=${shortId(U3)}`)).users.map((u) => u.id)).toEqual([U3]);

    const card = await owner.json<{ user: { email: string } }>(`/admin/v1/users/${U2}`);
    expect(card.user.email).toBe('maria.lopez@example.com');
    expect(await (await owner.get(`/admin/users/${U2}`)).text()).toContain('maria.lopez@example.com');

    const csv = await (await owner.get('/admin/users/export.csv')).text();
    expect(csv.split('\n')).toHaveLength(4);
    expect(csv).not.toContain('maria.lopez');
  });

  it('never shows emails to the analyst, and gives them no actions', async () => {
    const { as } = setup();
    const analyst = await as('numbers only please');
    const html = await (await analyst.get('/admin/users')).text();
    expect(html).not.toContain('@example.com');
    const list = await analyst.json<{ users: { email: string }[] }>('/admin/v1/users');
    expect(list.users.every((u) => u.email === 'hidden')).toBe(true);
    const card = await analyst.get(`/admin/users/${U2}`);
    const text = await card.text();
    expect(text).not.toContain('maria');
    expect(text).not.toContain('Delete account');
    expect((await analyst.json<{ user: { email: string } }>(`/admin/v1/users/${U2}`)).user.email).toBe('hidden');
    expect((await analyst.post(`/admin/users/${U2}/grant-premium`)).status).toBe(403);
    expect((await analyst.del(`/admin/v1/users/${U2}`)).status).toBe(403);
  });

  it('gives Premium for a year, once, and writes it to the audit log', async () => {
    const { db, as } = setup();
    const owner = await as('correct horse battery');
    const res = await owner.post(`/admin/users/${U2}/grant-premium`);
    expect(res.headers.get('location')).toContain(`/admin/users/${U2}?ok=`);
    expect(getPlan(db, `user:${U2}`, U2).premium).toBe(true);
    const row = db
      .prepare('SELECT promo, cancel_at_period_end, current_period_end FROM subscriptions WHERE user_id = ?')
      .get(U2) as {
      promo: number;
      cancel_at_period_end: number;
      current_period_end: string;
    };
    expect(row.promo).toBe(1);
    expect(row.cancel_at_period_end).toBe(1);
    expect(Date.parse(row.current_period_end) - Date.now()).toBeGreaterThan(364 * 86_400_000);
    expect(audits(db)).toEqual([expect.objectContaining({ action: 'user.grant_premium', object_id: U2 })]);

    const again = await owner.post(`/admin/v1/users/${U2}/grant-premium`);
    expect(again.status).toBe(400);
    expect(audits(db)).toHaveLength(1);
    expect(funnelReport(db, '30d')).toMatchObject({ paidSubscribers: 0, promoSubscribers: 1 });
  });

  it('keeps the gift when Stripe reports an old subscription ended', async () => {
    const { db, webhook, as } = setup();
    const owner = await as('correct horse battery');
    await webhook('customer.subscription.deleted', sub({ status: 'canceled' }));
    await owner.post(`/admin/users/${U1}/grant-premium`);
    await webhook('customer.subscription.deleted', sub({ status: 'canceled' }));
    expect(getPlan(db, `user:${U1}`, U1).premium).toBe(true);
    await webhook('customer.subscription.created', sub({ id: 'sub_2', status: 'active' }));
    expect((db.prepare('SELECT promo FROM subscriptions WHERE user_id = ?').get(U1) as { promo: number }).promo).toBe(
      0,
    );
  });

  it('deletes an account: cancels Stripe, removes the user, logs it', async () => {
    const { db, stripe, webhook, as } = setup();
    await webhook('customer.subscription.created', sub({ status: 'active' }));
    const owner = await as('correct horse battery');
    const res = await owner.post(`/admin/users/${U1}/delete`);
    expect(res.headers.get('location')).toContain('/admin/users?ok=');
    expect(stripe.subscriptions.cancel).toHaveBeenCalledWith('sub_1');
    expect(db.prepare('SELECT 1 FROM users WHERE id = ?').get(U1)).toBeUndefined();
    expect(audits(db)).toEqual([expect.objectContaining({ action: 'user.delete', object_id: U1 })]);

    expect((await owner.del(`/admin/v1/users/${U2}`)).status).toBe(200);
    expect(db.prepare('SELECT 1 FROM users WHERE id = ?').get(U2)).toBeUndefined();
    expect((await owner.del(`/admin/v1/users/${U2}`)).status).toBe(404);
  });

  it('lists payments and the funnel as JSON', async () => {
    const { webhook, as } = setup();
    await payingCustomer(webhook);
    const analyst = await as('numbers only please');
    const tx = await analyst.json<{ transactions: { id: string }[] }>('/admin/v1/transactions?range=30d');
    expect(tx.transactions.map((t) => t.id)).toEqual(['re_ch_1', 'in_2', 'in_1']);
    const funnel = await analyst.json<{ ok: boolean; mrrCents: number }>('/admin/v1/analytics/funnel?range=7d');
    expect(funnel).toMatchObject({ ok: true, mrrCents: 333 });
    const html = await (await analyst.get('/admin/users')).text();
    expect(html).toContain('Trial converted');
    expect(html).toContain('Refunded');
  });
});

describe('helpers', () => {
  it('masks emails and shortens ids', () => {
    expect(maskEmail('maria.lopez@example.com')).toBe('m***z@example.com');
    expect(maskEmail('a@b.co')).toBe('a***@b.co');
    expect(maskEmail(null)).toBe('—');
    expect(shortId(U1)).toBe('usr_1a2b3c4d');
  });

  it('leaves testers out of the list and the numbers until they are asked for', async () => {
    const { db, as } = setup();
    const owner = await as('correct horse battery');
    db.prepare(
      `INSERT INTO transactions (id, user_id, kind, status, amount_cents, currency, at) VALUES ('ch_t', ?, 'subscription', 'paid', 3999, 'usd', ?)`,
    ).run(U1, daysAgo(1));
    expect((await owner.post(`/admin/users/${U1}/tester`)).status).toBeLessThan(400);

    type Users = { total: number; users: { id: string; tester: boolean }[] };
    const hidden = await owner.json<Users>('/admin/v1/users');
    expect(hidden.total).toBe(2);
    expect(hidden.users.map((u) => u.id)).not.toContain(U1);
    expect((await owner.json<Users>('/admin/v1/users?q=cook')).total).toBe(0);
    const shown = await owner.json<Users>('/admin/v1/users?testers=1');
    expect(shown.total).toBe(3);
    expect(shown.users.find((u) => u.id === U1)?.tester).toBe(true);

    expect(funnelReport(db, '30d')).toMatchObject({ totalUsers: 2, newUsers: 1, revenue: { grossCents: 0 } });
    expect(funnelReport(db, '30d', true)).toMatchObject({ totalUsers: 3, newUsers: 2, revenue: { grossCents: 3999 } });

    const page = await (await owner.get('/admin/users')).text();
    expect(page).toContain('Include testers');
    expect(page).not.toContain('usr_1a2b3c4d');
    expect(page).toContain('/admin/users/export.csv?plan=all"');
    const all = await (await owner.get('/admin/users?testers=1')).text();
    expect(all).toContain('usr_1a2b3c4d');
    expect(all).toContain('testers=1');
    expect(await (await owner.get('/admin/users/export.csv')).text()).not.toContain('usr_1a2b3c4d');

    await owner.post(`/admin/users/${U1}/not-tester`);
    expect((await owner.json<Users>('/admin/v1/users')).total).toBe(3);
  });

  it('only lets those who may edit users mark a tester', async () => {
    const { db, as } = setup();
    const analyst = await as('numbers only please');
    expect((await analyst.post(`/admin/users/${U2}/tester`)).status).toBe(403);
    expect(db.prepare('SELECT tester FROM users WHERE id = ?').get(U2)).toEqual({ tester: 0 });
  });
});
