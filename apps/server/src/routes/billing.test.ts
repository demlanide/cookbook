import { createHash } from 'node:crypto';

import Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../app';
import { openDb } from '../db';
import { ensureGiftPremium } from '../plan';
import type { StripeLike } from './billing';

const SECRET = 'whsec_test_secret';
const real = new Stripe('sk_test_dummy');

const subscription = (over: Record<string, unknown> = {}) =>
  ({
    id: 'sub_1',
    object: 'subscription',
    customer: 'cus_1',
    status: 'trialing',
    trial_end: Math.floor(Date.now() / 1000) + 7 * 86_400,
    cancel_at_period_end: false,
    metadata: { userId: 'u1' },
    items: { data: [{ current_period_end: Math.floor(Date.now() / 1000) + 7 * 86_400 }] },
    ...over,
  }) as unknown as Stripe.Subscription;

function setup() {
  const db = openDb(':memory:');
  db.prepare(`INSERT INTO users (id, email, created_at) VALUES ('u1', 'cook@x.co', 'x')`).run();
  db.prepare(`INSERT INTO sessions VALUES (?, 'u1', 'x', 'x')`).run(createHash('sha256').update('tok').digest('hex'));
  const stripe = {
    customers: { create: vi.fn(async () => ({ id: 'cus_1' })) },
    checkout: { sessions: { create: vi.fn(async () => ({ url: 'https://checkout.stripe.com/c/pay/cs_1' })) } },
    billingPortal: { sessions: { create: vi.fn(async () => ({ url: 'https://billing.stripe.com/p/1' })) } },
    subscriptions: { retrieve: vi.fn(async () => subscription()), cancel: vi.fn(async () => ({})) },
    webhooks: real.webhooks,
  } satisfies StripeLike;
  const app = createApp({
    db,
    stripe,
    sendEmail: async () => {},
    billing: {
      priceId: 'price_1',
      monthlyPriceId: 'price_month',
      landingCouponId: 'HALF_FIRST_MONTH',
      siteUrl: 'https://dinnershelf.test',
      webhookSecret: SECRET,
      publicUrl: 'https://api.dinnershelf.test',
    },
  });
  const auth = { Authorization: 'Bearer tok', 'Content-Type': 'application/json' };
  const webhook = (event: object) => {
    const payload = JSON.stringify(event);
    return app.request('/billing/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': real.webhooks.generateTestHeaderString({ payload, secret: SECRET }) },
      body: payload,
    });
  };
  const plan = async () =>
    ((await (await app.request('/plan', { headers: auth })).json()) as { plan: { premium: boolean; status: string } })
      .plan;
  return { app, db, stripe, auth, webhook, plan };
}

describe('billing', () => {
  it('opens Stripe Checkout with a 7-day trial for the account', async () => {
    const { app, stripe, auth } = setup();
    const res = (await (await app.request('/billing/checkout', { method: 'POST', headers: auth })).json()) as {
      url: string;
      trialDays: number;
    };
    expect(res).toMatchObject({ url: 'https://checkout.stripe.com/c/pay/cs_1', trialDays: 7 });
    expect(stripe.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'subscription',
        customer: 'cus_1',
        client_reference_id: 'u1',
        line_items: [{ price: 'price_1', quantity: 1 }],
        subscription_data: { metadata: { userId: 'u1' }, trial_period_days: 7 },
        success_url: 'https://api.dinnershelf.test/billing/return?status=success',
      }),
    );
    expect((await app.request('/billing/checkout', { method: 'POST' })).status).toBe(401);
  });

  it('turns Premium on from Stripe’s webhook, and off when the subscription ends', async () => {
    const { webhook, plan } = setup();
    expect((await plan()).premium).toBe(false);

    const completed = await webhook({
      id: 'evt_1',
      object: 'event',
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_1', object: 'checkout.session', subscription: 'sub_1' } },
    });
    expect(completed.status).toBe(200);
    expect(await plan()).toMatchObject({ premium: true, status: 'trialing' });

    await webhook({
      id: 'evt_2',
      object: 'event',
      type: 'customer.subscription.deleted',
      data: { object: subscription({ status: 'canceled' }) },
    });
    expect(await plan()).toMatchObject({ premium: false, status: 'canceled' });
  });

  it('rejects webhooks without Stripe’s signature', async () => {
    const { app, plan } = setup();
    const res = await app.request('/billing/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': 't=1,v1=forged' },
      body: JSON.stringify({
        type: 'customer.subscription.updated',
        data: { object: subscription({ status: 'active' }) },
      }),
    });
    expect(res.status).toBe(400);
    expect((await plan()).premium).toBe(false);
  });

  it('gives the free week once, and cancels the subscription when the account is deleted', async () => {
    const { app, stripe, auth, webhook } = setup();
    await webhook({
      id: 'evt_3',
      object: 'event',
      type: 'customer.subscription.updated',
      data: { object: subscription({ status: 'canceled' }) },
    });
    const again = (await (await app.request('/billing/checkout', { method: 'POST', headers: auth })).json()) as {
      trialDays: number;
    };
    expect(again.trialDays).toBe(0);

    await webhook({
      id: 'evt_4',
      object: 'event',
      type: 'customer.subscription.updated',
      data: { object: subscription({ status: 'active' }) },
    });
    expect((await app.request('/me', { method: 'DELETE', headers: auth })).status).toBe(200);
    expect(stripe.subscriptions.cancel).toHaveBeenCalledWith('sub_1');
  });

  it('opens Stripe on the cancel step for "Cancel subscription" in the app', async () => {
    const { app, stripe, auth, webhook } = setup();
    await webhook({
      id: 'evt_1',
      object: 'event',
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_1', object: 'checkout.session', subscription: 'sub_1' } },
    });
    const res = await app.request('/billing/portal', { method: 'POST', headers: auth, body: '{"flow":"cancel"}' });
    expect(await res.json()).toMatchObject({ ok: true, url: 'https://billing.stripe.com/p/1' });
    expect(stripe.billingPortal.sessions.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        customer: 'cus_1',
        flow_data: expect.objectContaining({
          type: 'subscription_cancel',
          subscription_cancel: { subscription: 'sub_1' },
        }),
      }),
    );
    // Plain "Manage subscription" opens the portal's home.
    await app.request('/billing/portal', { method: 'POST', headers: auth });
    expect(stripe.billingPortal.sessions.create).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ flow_data: expect.anything() }),
    );
  });

  it('opens Stripe for Premium given without it, keeping the gift', async () => {
    const { app, db, stripe, auth } = setup();
    const userId = (db.prepare('SELECT id FROM users').get() as { id: string }).id;
    ensureGiftPremium(db, userId);
    const res = await app.request('/billing/portal', { method: 'POST', headers: auth });
    expect(await res.json()).toMatchObject({ ok: true, url: 'https://billing.stripe.com/p/1' });
    expect(stripe.customers.create).toHaveBeenCalledTimes(1);
    expect(db.prepare('SELECT status, stripe_customer_id FROM subscriptions').get()).toEqual({
      status: 'active',
      stripe_customer_id: 'cus_1',
    });
  });

  it('sends people back to the app after paying', async () => {
    const { app } = setup();
    const html = await (await app.request('/billing/return?status=success')).text();
    expect(html).toContain('dinnershelf://billing?status=success');
    expect(await (await app.request('/billing/return?status=<script>')).text()).toContain('status=cancel');
  });
});

describe('monthly Premium and the landing page offer', () => {
  const json = { 'Content-Type': 'application/json' };
  const monthly = (over: Record<string, unknown> = {}) =>
    subscription({
      id: 'sub_m',
      customer: 'cus_new',
      status: 'active',
      trial_end: null,
      metadata: { email: 'new@cook.co', source: 'landing' },
      items: {
        data: [
          {
            current_period_end: Math.floor(Date.now() / 1000) + 30 * 86_400,
            price: { recurring: { interval: 'month' } },
          },
        ],
      },
      ...over,
    });

  it('bills the monthly plan in the app without a trial', async () => {
    const { app, stripe, auth } = setup();
    const res = await app.request('/billing/checkout', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ plan: 'month' }),
    });
    expect(await res.json()).toMatchObject({ ok: true, trialDays: 0 });
    expect(stripe.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        line_items: [{ price: 'price_month', quantity: 1 }],
        subscription_data: { metadata: { userId: 'u1' } },
      }),
    );
  });

  it('opens Stripe with half off the first month for an email, with no account yet', async () => {
    const { app, stripe } = setup();
    const res = await app.request('/checkout/landing', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ email: ' New@Cook.co ' }),
    });
    expect(await res.json()).toEqual({ ok: true, url: 'https://checkout.stripe.com/c/pay/cs_1' });
    expect(stripe.checkout.sessions.create).toHaveBeenCalledWith({
      mode: 'subscription',
      customer_email: 'new@cook.co',
      line_items: [{ price: 'price_month', quantity: 1 }],
      discounts: [{ coupon: 'HALF_FIRST_MONTH' }],
      subscription_data: { metadata: { email: 'new@cook.co', source: 'landing' } },
      success_url: 'https://dinnershelf.test/?checkout=success',
      cancel_url: 'https://dinnershelf.test/?checkout=cancel',
    });
    const bad = await app.request('/checkout/landing', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ email: 'nope' }),
    });
    expect(bad.status).toBe(400);
  });

  it('keeps the Premium under the email until that person signs in', async () => {
    const { app, db, webhook } = setup();
    await webhook({
      id: 'evt_m1',
      object: 'event',
      type: 'customer.subscription.created',
      data: { object: monthly() },
    });
    const user = db.prepare(`SELECT id, acquisition FROM users WHERE email = 'new@cook.co'`).get() as {
      id: string;
      acquisition: string;
    };
    expect(user.acquisition).toBe('landing');
    db.prepare(`INSERT INTO sessions VALUES (?, ?, 'x', 'x')`).run(
      createHash('sha256').update('tok2').digest('hex'),
      user.id,
    );
    const plan = (await (await app.request('/plan', { headers: { Authorization: 'Bearer tok2' } })).json()) as {
      plan: { premium: boolean; interval: string };
    };
    expect(plan.plan).toMatchObject({ premium: true, interval: 'month' });

    // The same email can't take the offer again.
    const again = await app.request('/checkout/landing', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ email: 'new@cook.co' }),
    });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: 'already_premium' });
  });

  it('is only for people who never paid for Premium', async () => {
    const { app, db } = setup();
    db.prepare(
      `INSERT INTO transactions (id, user_id, kind, status, amount_cents, currency, at) VALUES ('in_1', 'u1', 'subscription', 'paid', 3999, 'usd', 'x')`,
    ).run();
    const res = await app.request('/checkout/landing', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ email: 'cook@x.co' }),
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'not_new' });
  });
});
