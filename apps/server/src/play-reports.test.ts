import { createHash } from 'node:crypto';

import Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from './app';
import { openDb } from './db';
import { flushPlayReports, type PlaySend } from './play-reports';
import type { StripeLike } from './routes/billing';

const SECRET = 'whsec_test_secret';
const real = new Stripe('sk_test_dummy');
const PKG = 'com.dinnershelf.app';

function setup() {
  const db = openDb(':memory:');
  db.prepare(`INSERT INTO users (id, email, created_at) VALUES ('u1', 'cook@x.co', 'x')`).run();
  db.prepare(`INSERT INTO sessions VALUES (?, 'u1', 'x', 'x')`).run(createHash('sha256').update('tok').digest('hex'));
  const stripe = {
    customers: { create: vi.fn(async () => ({ id: 'cus_1' })) },
    checkout: { sessions: { create: vi.fn(async () => ({ url: 'https://checkout.stripe.com/c/pay/cs_1' })) } },
    billingPortal: { sessions: { create: vi.fn(async () => ({ url: 'https://billing.stripe.com/p/1' })) } },
    subscriptions: { retrieve: vi.fn(), cancel: vi.fn(async () => ({})) },
    webhooks: real.webhooks,
    invoicePayments: { list: vi.fn(async () => ({ data: [{ invoice: 'in_2' }] })) },
  } satisfies StripeLike;
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  let answer = 200;
  const playSend: PlaySend = async (path, body) => {
    sent.push({ path, body: body as Record<string, unknown> });
    return { status: answer, text: answer === 200 ? '{}' : 'nope' };
  };
  const app = createApp({
    db,
    stripe,
    // The test sends explicitly, so every report goes out exactly when it says.
    playSend: null,
    sendEmail: async () => {},
    billing: { priceId: 'price_1', monthlyPriceId: 'price_month', webhookSecret: SECRET, publicUrl: 'https://api.dinnershelf.test' },
  });
  const auth = { Authorization: 'Bearer tok', 'Content-Type': 'application/json' };
  const webhook = async (event: object) => {
    const payload = JSON.stringify(event);
    await app.request('/billing/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': real.webhooks.generateTestHeaderString({ payload, secret: SECRET }) },
      body: payload,
    });
    await flushPlayReports(db, playSend);
  };
  const checkout = async (body: object) =>
    app.request('/billing/checkout', { method: 'POST', headers: auth, body: JSON.stringify(body) });
  const playRef = () =>
    (stripe.checkout.sessions.create.mock.calls.at(-1) as unknown as [Stripe.Checkout.SessionCreateParams])[0]
      .subscription_data?.metadata?.playRef as string | undefined;
  const paid = (id: string, amount: number, ref: string | undefined, paidAt: number) => ({
    id: `evt_${id}`,
    type: 'invoice.paid',
    created: paidAt,
    data: {
      object: {
        id,
        object: 'invoice',
        customer: 'cus_1',
        amount_paid: amount,
        currency: 'usd',
        total_taxes: [],
        created: paidAt,
        status_transitions: { paid_at: paidAt },
        parent: {
          type: 'subscription_details',
          subscription_details: { subscription: 'sub_1', metadata: { userId: 'u1', ...(ref ? { playRef: ref } : {}) } },
        },
      },
    },
  });
  return { db, stripe, sent, setAnswer: (s: number) => (answer = s), webhook, checkout, playRef, paid };
}

describe('Google Play external content links', () => {
  it('keeps Play’s token behind a ref on the Stripe subscription, never the token itself', async () => {
    const { checkout, playRef, db } = setup();
    expect((await checkout({ plan: 'year', playToken: 'play-token-1' })).status).toBe(200);
    const ref = playRef();
    expect(ref).toMatch(/^[0-9a-f-]{36}$/);
    expect(db.prepare('SELECT token FROM play_link_tokens WHERE ref = ?').get(ref)).toEqual({ token: 'play-token-1' });

    await checkout({ plan: 'year' });
    expect(playRef()).toBeUndefined();
  });

  it('reports the $0 trial with the token, then renewals against it, in dollars as micros', async () => {
    const { checkout, playRef, webhook, paid, sent } = setup();
    await checkout({ plan: 'year', playToken: 'play-token-1' });
    const ref = playRef();

    await webhook(paid('in_1', 0, ref, 1_800_000_000));
    expect(sent).toHaveLength(1);
    expect(sent[0].path).toBe(`applications/${PKG}/externalTransactions?externalTransactionId=sub_1`);
    expect(sent[0].body).toEqual({
      originalPreTaxAmount: { priceMicros: '0', currency: 'USD' },
      originalTaxAmount: { priceMicros: '0', currency: 'USD' },
      transactionTime: new Date(1_800_000_000_000).toISOString(),
      userTaxAddress: { regionCode: 'US' },
      recurringTransaction: {
        externalTransactionToken: 'play-token-1',
        externalSubscription: { subscriptionType: 'RECURRING' },
      },
      externalOfferDetails: { linkType: 'LINK_TO_DIGITAL_CONTENT_OFFER' },
    });

    await webhook(paid('in_2', 3999, ref, 1_800_600_000));
    expect(sent[1].path).toBe(`applications/${PKG}/externalTransactions?externalTransactionId=in_2`);
    expect(sent[1].body).toMatchObject({
      originalPreTaxAmount: { priceMicros: '39990000', currency: 'USD' },
      recurringTransaction: { initialExternalTransactionId: 'sub_1' },
    });
    expect(JSON.stringify(sent[1].body)).not.toContain('play-token-1');

    // Stripe sends the same event again: nothing new for Google.
    await webhook(paid('in_2', 3999, ref, 1_800_600_000));
    expect(sent).toHaveLength(2);
  });

  it('leaves purchases that didn’t come through Play alone', async () => {
    const { checkout, webhook, paid, sent, db } = setup();
    await checkout({ plan: 'year' });
    await webhook(paid('in_1', 3999, undefined, 1_800_000_000));
    expect(sent).toHaveLength(0);
    expect(db.prepare('SELECT COUNT(*) AS n FROM play_reports').get()).toEqual({ n: 0 });
  });

  it('reports refunds of a reported payment, partial then the rest', async () => {
    const { checkout, playRef, webhook, paid, sent } = setup();
    await checkout({ plan: 'month', playToken: 'play-token-1' });
    await webhook(paid('in_1', 899, playRef(), 1_800_000_000));
    await webhook(paid('in_2', 899, playRef(), 1_802_600_000));
    const refund = (refunded: number) => ({
      id: `evt_re_${refunded}`,
      type: 'charge.refunded',
      created: 1_803_000_000,
      data: { object: { id: 'ch_2', object: 'charge', payment_intent: 'pi_2', amount_refunded: refunded, currency: 'usd' } },
    });

    await webhook(refund(300));
    expect(sent[2].path).toBe(`applications/${PKG}/externalTransactions/in_2:refund`);
    expect(sent[2].body).toEqual({
      refundTime: new Date(1_803_000_000_000).toISOString(),
      partialRefund: { refundId: 'in_2.refund.300', refundPreTaxAmount: { priceMicros: '3000000', currency: 'USD' } },
    });

    await webhook(refund(899));
    expect(sent[3].body).toMatchObject({
      partialRefund: { refundId: 'in_2.refund.899', refundPreTaxAmount: { priceMicros: '5990000' } },
    });
    await webhook(refund(899));
    expect(sent).toHaveLength(4);
  });

  it('retries what Google refused, and holds renewals until their first payment is accepted', async () => {
    const { checkout, playRef, webhook, paid, sent, setAnswer, db } = setup();
    await checkout({ plan: 'year', playToken: 'play-token-1' });
    setAnswer(500);
    await webhook(paid('in_1', 0, playRef(), 1_800_000_000));
    await webhook(paid('in_2', 3999, playRef(), 1_800_600_000));
    // The first was tried after each webhook; the renewal waited behind it.
    expect(sent.map((s) => s.path.split('=').at(-1))).toEqual(['sub_1', 'sub_1']);
    expect(db.prepare(`SELECT last_error FROM play_reports WHERE external_id = 'sub_1'`).get()).toEqual({
      last_error: 'HTTP 500: nope',
    });

    setAnswer(200);
    await flushPlayReports(db, async (path, body) => {
      sent.push({ path, body: body as Record<string, unknown> });
      return { status: path.includes('sub_1') ? 409 : 200, text: '' };
    });
    expect(sent.slice(2).map((s) => s.path.split('=').at(-1))).toEqual(['sub_1', 'in_2']);
    expect(db.prepare(`SELECT COUNT(*) AS n FROM play_reports WHERE status = 'reported'`).get()).toEqual({ n: 2 });
  });
});
