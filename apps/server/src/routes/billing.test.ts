import { createHash } from 'node:crypto';

import Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../app';
import { openDb } from '../db';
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
    billing: { priceId: 'price_1', webhookSecret: SECRET, publicUrl: 'https://api.dinnershelf.test' },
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

  it('sends people back to the app after paying', async () => {
    const { app } = setup();
    const html = await (await app.request('/billing/return?status=success')).text();
    expect(html).toContain('dinnershelf://billing?status=success');
    expect(await (await app.request('/billing/return?status=<script>')).text()).toContain('status=cancel');
  });
});
