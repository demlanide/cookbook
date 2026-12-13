import { createHash } from 'node:crypto';

import Stripe from 'stripe';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../app';
import { openDb } from '../db';
import { fallbackClientId, ga4Mp, ga4Payload } from '../ga4';
import { capiEvent, metaCapi } from '../meta-capi';
import { getPlan, saveSubscription } from '../plan';
import type { BillingConfig, StripeLike } from './billing';

const SECRET = 'whsec_test_secret';
const real = new Stripe('sk_test_dummy');
const json = { 'Content-Type': 'application/json' };
const FUTURE = '2999-01-01T00:00:00Z';

const subscription = (over: Record<string, unknown> = {}) =>
  ({
    id: 'sub_y',
    object: 'subscription',
    customer: 'cus_y',
    status: 'active',
    trial_end: null,
    cancel_at_period_end: false,
    metadata: { email: 'new@cook.co', source: 'start', arm: 'year', plan: 'year' },
    items: {
      data: [
        {
          current_period_end: Math.floor(Date.now() / 1000) + 365 * 86_400,
          price: { recurring: { interval: 'year' } },
        },
      ],
    },
    ...over,
  }) as unknown as Stripe.Subscription;

const startMeta = (over: Record<string, string> = {}) => ({
  email: 'new@cook.co',
  source: 'start',
  arm: 'lifetime',
  plan: 'lifetime',
  event_id: 'evt-abc123',
  utm_source: 'meta',
  utm_content: 'ad_7',
  fbp: 'fb.1.1700000000000.123456',
  fbc: 'fb.1.1700000000000.IwAR1abc',
  consent: 'true',
  ...over,
});

const lifetimeSession = (over: Record<string, unknown> = {}) => ({
  id: 'cs_life_1',
  object: 'checkout.session',
  mode: 'payment',
  payment_status: 'paid',
  payment_intent: 'pi_1',
  customer: 'cus_life',
  amount_total: 5900,
  currency: 'usd',
  metadata: startMeta(),
  ...over,
});

function setup({
  billing = {},
  capiFetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response('{}', { status: 200 })),
  gaFetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(null, { status: 204 })),
  ga4 = true,
}: { billing?: Partial<BillingConfig>; capiFetch?: ReturnType<typeof vi.fn>; gaFetch?: ReturnType<typeof vi.fn>; ga4?: boolean } = {}) {
  const db = openDb(':memory:');
  const stripe = {
    customers: { create: vi.fn(async () => ({ id: 'cus_1' })) },
    checkout: {
      sessions: {
        create: vi.fn(async (_p: Stripe.Checkout.SessionCreateParams) => ({
          url: 'https://checkout.stripe.com/c/pay/cs_1',
        })),
      },
    },
    billingPortal: { sessions: { create: vi.fn(async () => ({ url: 'https://billing.stripe.com/p/1' })) } },
    subscriptions: { retrieve: vi.fn(async () => subscription()), cancel: vi.fn(async () => ({})) },
    webhooks: real.webhooks,
  } satisfies StripeLike;
  const app = createApp({
    db,
    stripe,
    sendEmail: async () => {},
    metaCapi: metaCapi({ pixelId: 'px_1', token: 'tok_secret', fetch: capiFetch as unknown as typeof fetch }),
    ga4: ga4 ? ga4Mp({ measurementId: 'G-TEST1', apiSecret: 'ga_secret', fetch: gaFetch as unknown as typeof fetch }) : null,
    billing: {
      priceId: 'price_year',
      monthlyPriceId: 'price_month',
      landingCouponId: 'HALF_FIRST_MONTH',
      foundingCouponId: 'FOUNDING_HALF_YEAR',
      lifetimePriceId: 'price_life',
      offerEndsAt: FUTURE,
      lifetimeSeats: 500,
      siteUrl: 'https://dinnershelf.test',
      webhookSecret: SECRET,
      publicUrl: 'https://api.dinnershelf.test',
      ...billing,
    },
  });
  const start = (body: Record<string, unknown>) =>
    app.request('/checkout/start', { method: 'POST', headers: json, body: JSON.stringify(body) });
  const webhook = (event: object) => {
    const payload = JSON.stringify({ object: 'event', created: Math.floor(Date.now() / 1000), ...event });
    return app.request('/billing/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': real.webhooks.generateTestHeaderString({ payload, secret: SECRET }) },
      body: payload,
    });
  };
  const completed = (session: object, id = 'evt_c1') =>
    webhook({ id, type: 'checkout.session.completed', data: { object: session } });
  const userId = (email = 'new@cook.co') =>
    (db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: string } | undefined)?.id;
  const premium = (email = 'new@cook.co') => {
    const id = userId(email);
    return !!id && getPlan(db, `user:${id}`, id).premium;
  };
  const status = async () =>
    (await (await app.request('/offer/status')).json()) as {
      open: boolean;
      endsAt: string;
      lifetimeLeft: number;
      lifetimeSeats: number;
    };
  return { app, db, stripe, start, webhook, completed, userId, premium, status, capiFetch, gaFetch };
}

const body = (over: Record<string, unknown> = {}) => ({
  email: ' New@Cook.co ',
  plan: 'year',
  arm: 'founding',
  utm_source: 'meta',
  utm_medium: 'paid_social',
  utm_campaign: 'founding',
  utm_content: 'ad_7',
  event_id: 'evt-abc123',
  fbp: 'fb.1.1700000000000.123456',
  fbc: 'fb.1.1700000000000.IwAR1abc',
  consent: true,
  ...over,
});

afterEach(() => vi.restoreAllMocks());

describe('founding offer checkout (/checkout/start)', () => {
  const meta = (plan: string, arm = 'founding') => ({
    email: 'new@cook.co',
    source: 'start',
    arm,
    plan,
    event_id: 'evt-abc123',
    utm_source: 'meta',
    utm_medium: 'paid_social',
    utm_campaign: 'founding',
    utm_content: 'ad_7',
    fbp: 'fb.1.1700000000000.123456',
    fbc: 'fb.1.1700000000000.IwAR1abc',
    consent: 'true',
  });

  it('opens Year at half off the first year, with no trial, closing with the offer', async () => {
    const { start, stripe } = setup();
    const res = await start(body());
    expect(await res.json()).toEqual({ ok: true, url: 'https://checkout.stripe.com/c/pay/cs_1' });
    const params = stripe.checkout.sessions.create.mock.calls[0][0];
    expect(params).toEqual({
      mode: 'subscription',
      customer_email: 'new@cook.co',
      line_items: [{ price: 'price_year', quantity: 1 }],
      discounts: [{ coupon: 'FOUNDING_HALF_YEAR' }],
      metadata: meta('year'),
      subscription_data: { metadata: meta('year') },
      expires_at: expect.any(Number),
      success_url: 'https://dinnershelf.test/start/founding/?checkout=success&plan=year&eid=evt-abc123',
      cancel_url: 'https://dinnershelf.test/start/founding/?checkout=cancel',
    });
    expect(params.expires_at! - Math.floor(Date.now() / 1000)).toBeGreaterThan(86_390);
  });

  it('opens Lifetime as a one-time payment with a customer kept for refunds', async () => {
    const { start, stripe } = setup();
    expect((await start(body({ plan: 'lifetime', arm: 'lifetime' }))).status).toBe(200);
    expect(stripe.checkout.sessions.create).toHaveBeenCalledWith({
      mode: 'payment',
      customer_email: 'new@cook.co',
      customer_creation: 'always',
      line_items: [{ price: 'price_life', quantity: 1 }],
      metadata: meta('lifetime', 'lifetime'),
      payment_intent_data: { metadata: meta('lifetime', 'lifetime') },
      expires_at: expect.any(Number),
      success_url: 'https://dinnershelf.test/start/lifetime/?checkout=success&plan=lifetime&eid=evt-abc123',
      cancel_url: 'https://dinnershelf.test/start/lifetime/?checkout=cancel',
    });
  });

  it('opens Month with the landing coupon, and keeps it after the offer ends', async () => {
    const { start, stripe } = setup({ billing: { offerEndsAt: '2020-01-01T00:00:00Z' } });
    expect((await start(body({ plan: 'month', arm: 'year' }))).status).toBe(200);
    expect(stripe.checkout.sessions.create).toHaveBeenCalledWith({
      mode: 'subscription',
      customer_email: 'new@cook.co',
      line_items: [{ price: 'price_month', quantity: 1 }],
      discounts: [{ coupon: 'HALF_FIRST_MONTH' }],
      metadata: meta('month', 'year'),
      subscription_data: { metadata: meta('month', 'year') },
      success_url: 'https://dinnershelf.test/start/year/?checkout=success&plan=month&eid=evt-abc123',
      cancel_url: 'https://dinnershelf.test/start/year/?checkout=cancel',
    });
  });

  it('ends an open Checkout page with the offer', async () => {
    const end = Date.now() + 2 * 3_600_000;
    const { start, stripe } = setup({ billing: { offerEndsAt: new Date(end).toISOString() } });
    await start(body());
    const params = stripe.checkout.sessions.create.mock.calls[0][0];
    expect(params.expires_at).toBe(Math.floor(end / 1000));
  });

  it('refuses a bad email or plan, and drops tracking that does not fit instead of the sale', async () => {
    const { start, stripe } = setup();
    const bad = async (b: Record<string, unknown>) => (await start(b)).json();
    expect(await bad(body({ email: 'nope' }))).toMatchObject({ ok: false, error: 'invalid_email' });
    expect(await bad(body({ plan: 'forever' }))).toMatchObject({ ok: false, error: 'invalid_plan' });
    expect(await bad(body({ arm: 'other' }))).toMatchObject({ ok: false, error: 'invalid_plan' });
    expect((await start(null as unknown as Record<string, unknown>)).status).toBe(400);
    expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();

    const ok = await start(
      body({ fbp: 'not a cookie', utm_content: 'x'.repeat(300), event_id: undefined, consent: 'yes' }),
    );
    expect(ok.status).toBe(200);
    const params = stripe.checkout.sessions.create.mock.calls[0][0];
    expect(params.metadata).not.toHaveProperty('fbp');
    expect(params.metadata!.utm_content).toHaveLength(100);
    expect(params.metadata!.event_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(params.metadata!.consent).toBe('false');
  });

  it('keeps the GA client and session ids only with consent, and drops malformed ones', async () => {
    const { start, stripe } = setup();
    const metaOf = (i: number) => stripe.checkout.sessions.create.mock.calls[i][0].metadata!;
    await start(body({ ga_cid: '1234567890.1700000000', ga_sid: '1700000123' }));
    expect(metaOf(0)).toMatchObject({ ga_cid: '1234567890.1700000000', ga_sid: '1700000123' });
    expect(stripe.checkout.sessions.create.mock.calls[0][0].subscription_data!.metadata).toMatchObject({
      ga_cid: '1234567890.1700000000',
    });
    expect(Object.keys(metaOf(0)).length).toBeLessThanOrEqual(50);
    await start(body({ ga_cid: '1234567890.1700000000', ga_sid: '1700000123', consent: false }));
    expect(metaOf(1)).not.toHaveProperty('ga_cid');
    expect(metaOf(1)).not.toHaveProperty('ga_sid');
    await start(body({ ga_cid: '<script>', ga_sid: '12ab', plan: 'lifetime', arm: 'lifetime' }));
    expect(metaOf(2)).not.toHaveProperty('ga_cid');
    expect(metaOf(2)).not.toHaveProperty('ga_sid');
    await start(body({ ga_cid: 'x'.repeat(65) }));
    expect(metaOf(3)).not.toHaveProperty('ga_cid');
  });

  it('refuses Year and Lifetime once the offer has ended', async () => {
    const { start, status, stripe } = setup({ billing: { offerEndsAt: '2020-01-01T00:00:00Z' } });
    for (const plan of ['year', 'lifetime']) {
      const res = await start(body({ plan }));
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ ok: false, error: 'offer_closed', message: expect.any(String) });
    }
    expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
    expect(await status()).toMatchObject({ open: false, endsAt: '2020-01-01T00:00:00.000Z' });
  });

  it('refuses Lifetime when the seats are gone', async () => {
    const { start, db, status } = setup({ billing: { lifetimeSeats: 2 } });
    const ins = db.prepare(
      `INSERT INTO transactions (id, kind, status, amount_cents, currency, at)
       VALUES (?, 'lifetime', ?, 5900, 'usd', 'x')`,
    );
    ins.run('lifetime_pi_a', 'paid');
    ins.run('lifetime_pi_b', 'refunded');
    expect(await status()).toMatchObject({ open: true, lifetimeLeft: 1, lifetimeSeats: 2 });
    ins.run('lifetime_pi_c', 'paid');
    const res = await start(body({ plan: 'lifetime', arm: 'lifetime' }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, error: 'sold_out' });
    expect((await start(body({ plan: 'year' }))).status).toBe(200);
    expect(await status()).toMatchObject({ lifetimeLeft: 0, lifetimeSeats: 2 });
  });

  it('refuses an email that has Premium or paid before, like the landing offer', async () => {
    const { start, db } = setup();
    db.prepare(`INSERT INTO users (id, email, created_at) VALUES ('u1', 'cook@x.co', 'x')`).run();
    saveSubscription(db, 'u1', {
      customerId: 'cus_1',
      subscriptionId: 'sub_1',
      status: 'active',
      trialEnd: null,
      currentPeriodEnd: new Date(Date.now() + 86_400_000).toISOString(),
      cancelAtPeriodEnd: false,
    });
    const res = await start(body({ email: 'cook@x.co', plan: 'lifetime' }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ ok: false, error: 'already_premium' });
  });

  it('answers /offer/status, cacheable for 30 seconds', async () => {
    const { app } = setup();
    const res = await app.request('/offer/status');
    expect(res.headers.get('cache-control')).toBe('public, max-age=30');
    expect(await res.json()).toEqual({
      open: true,
      endsAt: '2999-01-01T00:00:00.000Z',
      lifetimeLeft: 500,
      lifetimeSeats: 500,
    });
  });
});

describe('founding offer purchases (webhook)', () => {
  it('grants Lifetime by email, once, and counts the seat', async () => {
    const { completed, db, premium, status, userId } = setup();
    expect((await completed(lifetimeSession())).status).toBe(200);
    expect((await completed(lifetimeSession(), 'evt_c2')).status).toBe(200);
    expect(premium()).toBe(true);
    const id = userId()!;
    expect(db.prepare('SELECT acquisition FROM users WHERE id = ?').get(id)).toEqual({ acquisition: 'landing' });
    expect(getPlan(db, `user:${id}`, id)).toMatchObject({ premium: true, status: 'active', renewsAt: null });
    const row = db.prepare('SELECT status, interval, current_period_end, stripe_customer_id FROM subscriptions').get();
    expect(row).toEqual({
      status: 'active',
      interval: 'lifetime',
      current_period_end: null,
      stripe_customer_id: 'cus_life',
    });
    const seats = db.prepare(`SELECT id, user_id, status, amount_cents FROM transactions WHERE kind = 'lifetime'`).all();
    expect(seats).toEqual([{ id: 'lifetime_pi_1', user_id: id, status: 'paid', amount_cents: 5900 }]);
    expect(db.prepare('SELECT arm, plan, utm_content, amount_cents, payment_ref FROM offer_purchases').all()).toEqual([
      { arm: 'lifetime', plan: 'lifetime', utm_content: 'ad_7', amount_cents: 5900, payment_ref: 'pi_1' },
    ]);
    expect(await status()).toMatchObject({ lifetimeLeft: 499 });
  });

  it('does not grant anything for a Checkout that is not paid yet, until the payment comes through', async () => {
    const { completed, webhook, premium } = setup();
    await completed(lifetimeSession({ payment_status: 'unpaid' }));
    expect(premium()).toBe(false);
    await webhook({
      id: 'evt_async',
      type: 'checkout.session.async_payment_succeeded',
      data: { object: lifetimeSession() },
    });
    expect(premium()).toBe(true);
  });

  it('keeps Lifetime through news of a subscription', async () => {
    const { completed, webhook, premium, db } = setup();
    await completed(lifetimeSession());
    for (const status of ['canceled', 'past_due', 'active']) {
      await webhook({
        id: `evt_sub_${status}`,
        type: 'customer.subscription.updated',
        data: { object: subscription({ customer: 'cus_old', status, metadata: { email: 'new@cook.co' } }) },
      });
    }
    expect(premium()).toBe(true);
    expect(db.prepare('SELECT status, interval FROM subscriptions').get()).toEqual({
      status: 'active',
      interval: 'lifetime',
    });
  });

  it('takes Lifetime back on a full refund, frees the seat, and never re-grants it', async () => {
    const { completed, webhook, premium, db, status } = setup();
    await completed(lifetimeSession());
    const refund = (amount: number, full: boolean, id: string) =>
      webhook({
        id,
        type: 'charge.refunded',
        data: {
          object: {
            id: 'ch_1',
            object: 'charge',
            payment_intent: 'pi_1',
            customer: 'cus_life',
            amount_refunded: amount,
            refunded: full,
            currency: 'usd',
          },
        },
      });
    await refund(1000, false, 'evt_r1');
    expect(premium()).toBe(true);
    await refund(5900, true, 'evt_r2');
    expect(premium()).toBe(false);
    expect(await status()).toMatchObject({ lifetimeLeft: 500 });
    expect(db.prepare(`SELECT status FROM transactions WHERE kind = 'lifetime'`).get()).toEqual({ status: 'refunded' });
    expect(db.prepare(`SELECT amount_cents FROM transactions WHERE kind = 'refund'`).get()).toEqual({
      amount_cents: -5900,
    });
    expect(db.prepare('SELECT refunded FROM offer_purchases').get()).toEqual({ refunded: 1 });

    await completed(lifetimeSession(), 'evt_c_retry');
    expect(premium()).toBe(false);
  });

  it('grants a paid seat past the cap and logs it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { completed, premium } = setup({ billing: { lifetimeSeats: 1 } });
    await completed(lifetimeSession());
    await completed(
      lifetimeSession({ id: 'cs_life_2', payment_intent: 'pi_2', metadata: startMeta({ email: 'late@cook.co' }) }),
      'evt_c2',
    );
    expect(premium('late@cook.co')).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('lifetime seats oversold: 2 of 1'));
  });

  it('counts a Year purchase from the subscription Checkout', async () => {
    const { completed, premium, db, stripe } = setup();
    await completed({
      id: 'cs_y',
      object: 'checkout.session',
      mode: 'subscription',
      payment_status: 'paid',
      subscription: 'sub_y',
      invoice: 'in_y',
      amount_total: 1999,
      currency: 'usd',
      metadata: startMeta({ arm: 'year', plan: 'year' }),
    });
    expect(stripe.subscriptions.retrieve).toHaveBeenCalledWith('sub_y');
    expect(premium()).toBe(true);
    expect(db.prepare('SELECT plan, amount_cents, payment_ref FROM offer_purchases').get()).toEqual({
      plan: 'year',
      amount_cents: 1999,
      payment_ref: 'in_y',
    });
    expect(db.prepare(`SELECT count(*) AS n FROM transactions WHERE kind = 'lifetime'`).get()).toEqual({ n: 0 });
  });
});

describe('Meta Conversions API', () => {
  type Sent = { data: ReturnType<typeof capiEvent>[]; access_token: string };
  const sent = (f: ReturnType<typeof vi.fn>) => JSON.parse(f.mock.calls[0][1].body as string) as Sent;

  it('sends one Purchase with the pixel’s event id, once, when the buyer consented', async () => {
    const { completed, capiFetch } = setup();
    await completed(lifetimeSession());
    await completed(lifetimeSession(), 'evt_c2');
    await vi.waitFor(() => expect(capiFetch).toHaveBeenCalledTimes(1));
    expect(capiFetch.mock.calls[0][0]).toBe('https://graph.facebook.com/v21.0/px_1/events');
    const payload = sent(capiFetch);
    expect(payload.access_token).toBe('tok_secret');
    expect(payload.data).toEqual([
      {
        event_name: 'Purchase',
        event_time: expect.any(Number),
        event_id: 'evt-abc123',
        action_source: 'website',
        event_source_url: 'https://dinnershelf.test/start/lifetime/',
        user_data: {
          em: [createHash('sha256').update('new@cook.co').digest('hex')],
          fbp: 'fb.1.1700000000000.123456',
          fbc: 'fb.1.1700000000000.IwAR1abc',
        },
        custom_data: { value: 59, currency: 'USD', content_name: 'lifetime' },
      },
    ]);
  });

  it('sends the first Year payment at what was charged', async () => {
    const { completed, capiFetch } = setup();
    await completed({
      id: 'cs_y',
      object: 'checkout.session',
      mode: 'subscription',
      payment_status: 'paid',
      subscription: 'sub_y',
      invoice: 'in_y',
      amount_total: 1999,
      currency: 'usd',
      metadata: startMeta({ arm: 'founding', plan: 'year', event_id: 'evt-year-1' }),
    });
    await vi.waitFor(() => expect(capiFetch).toHaveBeenCalledTimes(1));
    expect(sent(capiFetch).data[0]).toMatchObject({
      event_id: 'evt-year-1',
      event_source_url: 'https://dinnershelf.test/start/founding/',
      custom_data: { value: 19.99, currency: 'USD' },
    });
  });

  it('sends nothing without consent, for an unpaid Checkout, or for other Checkouts', async () => {
    const { completed, capiFetch, premium } = setup();
    await completed(lifetimeSession({ metadata: startMeta({ consent: 'false' }) }));
    await completed(lifetimeSession({ id: 'cs_2', payment_intent: 'pi_2', payment_status: 'unpaid' }), 'evt_2');
    await completed(
      {
        id: 'cs_3',
        object: 'checkout.session',
        mode: 'subscription',
        subscription: 'sub_y',
        payment_status: 'paid',
        metadata: {},
      },
      'evt_3',
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(premium()).toBe(true);
    expect(capiFetch).not.toHaveBeenCalled();
  });

  it('is off without the pixel or the token, and logs failures without the token or the email', async () => {
    expect(metaCapi({ pixelId: 'px_1', token: null })).toBeNull();
    expect(metaCapi({ pixelId: '', token: 'tok' })).toBeNull();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const capiFetch = vi.fn(
      async () => new Response(JSON.stringify({ error: { message: 'Invalid parameter', code: 100 } }), { status: 400 }),
    );
    const { completed, premium } = setup({ capiFetch });
    expect((await completed(lifetimeSession())).status).toBe(200);
    expect(premium()).toBe(true);
    await vi.waitFor(() =>
      expect(errors).toHaveBeenCalledWith('meta capi purchase failed', 400, 100, 'Invalid parameter'),
    );
    const logged = JSON.stringify(errors.mock.calls);
    expect(logged).not.toContain('tok_secret');
    expect(logged).not.toContain('new@cook.co');

    const thrown = metaCapi({
      pixelId: 'px_1',
      token: 'tok_secret',
      fetch: (async () => {
        throw new Error('network down');
      }) as unknown as typeof fetch,
    })!;
    await expect(
      thrown({ eventId: 'e', eventTime: 1, sourceUrl: 'x', email: 'a@b.co', valueCents: 1, currency: 'usd' }),
    ).resolves.toBeUndefined();
  });
});

describe('GA4 Measurement Protocol', () => {
  type Sent = ReturnType<typeof ga4Payload>;
  const sent = (f: ReturnType<typeof vi.fn>, i = 0) => JSON.parse(f.mock.calls[i][1].body as string) as Sent;
  const withGa = (over: Record<string, string> = {}) =>
    startMeta({ ga_cid: '1234567890.1700000000', ga_sid: '1700000123', ...over });

  it('sends one purchase with the browser’s transaction id, once, when the buyer consented', async () => {
    const { completed, gaFetch } = setup();
    await completed(lifetimeSession({ metadata: withGa() }));
    await completed(lifetimeSession({ metadata: withGa() }), 'evt_c2');
    await vi.waitFor(() => expect(gaFetch).toHaveBeenCalledTimes(1));
    expect(gaFetch.mock.calls[0][0]).toBe(
      'https://www.google-analytics.com/mp/collect?measurement_id=G-TEST1&api_secret=ga_secret',
    );
    expect(gaFetch.mock.calls[0][1]).toMatchObject({ method: 'POST', headers: { 'content-type': 'application/json' } });
    expect(sent(gaFetch)).toEqual({
      client_id: '1234567890.1700000000',
      timestamp_micros: expect.any(Number),
      non_personalized_ads: true,
      consent: { ad_user_data: 'DENIED', ad_personalization: 'DENIED' },
      events: [
        {
          name: 'purchase',
          params: {
            transaction_id: 'evt-abc123',
            value: 59,
            currency: 'USD',
            items: [{ item_id: 'lifetime', item_name: 'Premium Lifetime', price: 59, quantity: 1 }],
            arm: 'lifetime',
            ad: 'ad_7',
            session_id: '1700000123',
            engagement_time_msec: 1,
          },
        },
      ],
    });
    const body = JSON.stringify(sent(gaFetch));
    expect(body).not.toContain('new@cook.co');
    expect(body).not.toContain(createHash('sha256').update('new@cook.co').digest('hex'));
  });

  it('sends the first Year payment at what was charged, with a client id made from the event id when GA gave none', async () => {
    const { completed, gaFetch } = setup();
    await completed({
      id: 'cs_y',
      object: 'checkout.session',
      mode: 'subscription',
      payment_status: 'paid',
      subscription: 'sub_y',
      invoice: 'in_y',
      amount_total: 1999,
      currency: 'usd',
      metadata: startMeta({ arm: 'founding', plan: 'year', event_id: 'evt-year-1' }),
    });
    await vi.waitFor(() => expect(gaFetch).toHaveBeenCalledTimes(1));
    const payload = sent(gaFetch);
    expect(payload.client_id).toBe(fallbackClientId('evt-year-1'));
    expect(payload.client_id).toMatch(/^\d+\.\d+$/);
    expect(payload.events[0].params).toMatchObject({
      transaction_id: 'evt-year-1',
      value: 19.99,
      currency: 'USD',
      items: [{ item_id: 'year', item_name: 'Premium first year', price: 19.99, quantity: 1 }],
      arm: 'founding',
      ad: 'ad_7',
    });
    expect(payload.events[0].params).not.toHaveProperty('session_id');
  });

  it('sends nothing without consent, for an unpaid or zero Checkout, or for other Checkouts', async () => {
    const { completed, gaFetch, capiFetch, premium } = setup();
    await completed(lifetimeSession({ metadata: withGa({ consent: 'false' }) }));
    await completed(lifetimeSession({ id: 'cs_2', payment_intent: 'pi_2', payment_status: 'unpaid' }), 'evt_2');
    await completed(
      lifetimeSession({ id: 'cs_4', payment_intent: 'pi_4', amount_total: 0, metadata: withGa({ email: 'zero@cook.co' }) }),
      'evt_4',
    );
    await completed(
      { id: 'cs_3', object: 'checkout.session', mode: 'subscription', subscription: 'sub_y', payment_status: 'paid', metadata: {} },
      'evt_3',
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(premium()).toBe(true);
    expect(gaFetch).not.toHaveBeenCalled();
    expect(capiFetch).toHaveBeenCalledTimes(1);
  });

  it('is off unless both the measurement id and the secret are set, and Meta still gets its purchase', async () => {
    expect(ga4Mp({ measurementId: 'G-TEST1', apiSecret: null })).toBeNull();
    expect(ga4Mp({ measurementId: '', apiSecret: 'ga_secret' })).toBeNull();
    expect(ga4Mp({ measurementId: undefined, apiSecret: undefined })).toBeNull();
    const { completed, capiFetch, gaFetch, premium } = setup({ ga4: false });
    await completed(lifetimeSession({ metadata: withGa() }));
    await vi.waitFor(() => expect(capiFetch).toHaveBeenCalledTimes(1));
    expect(premium()).toBe(true);
    expect(gaFetch).not.toHaveBeenCalled();
  });

  it('logs failures in one line without the secret, and never throws', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const gaFetch = vi.fn(async () => new Response('bad', { status: 500 }));
    const { completed, premium } = setup({ gaFetch });
    expect((await completed(lifetimeSession())).status).toBe(200);
    expect(premium()).toBe(true);
    await vi.waitFor(() => expect(errors).toHaveBeenCalledWith('ga4 purchase failed', 500));
    expect(JSON.stringify(errors.mock.calls)).not.toContain('ga_secret');

    const thrown = ga4Mp({
      measurementId: 'G-TEST1',
      apiSecret: 'ga_secret',
      fetch: (async () => {
        throw new Error('network down');
      }) as unknown as typeof fetch,
    })!;
    await expect(thrown({ eventId: 'e', eventTime: 1, valueCents: 1, currency: 'usd' })).resolves.toBeUndefined();
    expect(errors).toHaveBeenCalledWith('ga4 purchase failed', 'network down');
  });
});
