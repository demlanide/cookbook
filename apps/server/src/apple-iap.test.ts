import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import { funnelReport } from './admin/users-stats';
import { createApp } from './app';
import {
  appleVerifier,
  AppleSignatureError,
  type AppleNotification,
  type AppleRenewal,
  type AppleTransaction,
} from './apple-iap';
import { openDb } from './db';
import { ensureGiftPremium } from './plan';
import { applySubscription, cancelForDeletedUser, type StripeLike } from './routes/billing';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const DAY = 86_400_000;

const tx = (over: AppleTransaction = {}): AppleTransaction => ({
  transactionId: 't1',
  originalTransactionId: 'o1',
  productId: 'com.dinnershelf.premium.year',
  appAccountToken: U1.toUpperCase(),
  purchaseDate: Date.now(),
  expiresDate: Date.now() + 365 * DAY,
  signedDate: 1000,
  price: 39_990,
  currency: 'EUR',
  environment: 'Production',
  ...over,
});
const trial = (over: AppleTransaction = {}) =>
  tx({ offerType: 1, offerDiscountType: 'FREE_TRIAL', price: 0, expiresDate: Date.now() + 7 * DAY, ...over });

function setup() {
  const db = openDb(':memory:');
  for (const [id, email, token] of [
    [U1, 'a@x.co', 'one'],
    [U2, 'b@x.co', 'two'],
  ]) {
    db.prepare(`INSERT INTO users (id, email, created_at) VALUES (?, ?, 'x')`).run(id, email);
    db.prepare(`INSERT INTO sessions VALUES (?, ?, 'x', 'x')`).run(createHash('sha256').update(token).digest('hex'), id);
  }
  // Stands in for Apple's signature: "signed" JSON passes, anything else doesn't.
  const read = <T>(s: string): T => {
    if (s === 'offline') throw new AppleSignatureError(true);
    try {
      return JSON.parse(s) as T;
    } catch {
      throw new AppleSignatureError(false);
    }
  };
  const app = createApp({
    db,
    stripe: null,
    sendEmail: async () => {},
    apple: {
      transaction: async (s) => read<AppleTransaction>(s),
      notification: async (s) => read<AppleNotification>(s),
    },
  });
  const post = (path: string, body: object, token?: string) =>
    app.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  const buy = (t: AppleTransaction, token = 'one') => post('/billing/apple', { transaction: JSON.stringify(t) }, token);
  const notify = (type: string, transaction: AppleTransaction, renewal: AppleRenewal | null = null) =>
    post('/billing/apple/notifications', { signedPayload: JSON.stringify({ type, transaction, renewal }) });
  const plan = async (token = 'one') =>
    (
      (await (await app.request('/plan', { headers: { Authorization: `Bearer ${token}` } })).json()) as {
        plan: Record<string, unknown>;
      }
    ).plan;
  return { db, post, buy, notify, plan };
}

describe('Premium through Apple', () => {
  it('turns on with the purchase, needs an account and Apple’s signature', async () => {
    const { buy, plan, post } = setup();
    expect((await post('/billing/apple', { transaction: '{}' })).status).toBe(401);
    expect((await post('/billing/apple', { transaction: 'junk' }, 'one')).status).toBe(400);
    expect((await post('/billing/apple', { transaction: 'offline' }, 'one')).status).toBe(503);
    expect((await buy(tx({ productId: 'com.other.app' }))).status).toBe(400);
    expect((await plan()).premium).toBe(false);
    expect((await buy(trial())).status).toBe(200);
    expect(await plan()).toMatchObject({ premium: true, status: 'trialing', interval: 'year', provider: 'apple' });
  });

  it('follows Apple’s notifications: cancelled, renewed, payment failed, ended', async () => {
    const { buy, notify, plan } = setup();
    await buy(trial());
    await notify('DID_CHANGE_RENEWAL_STATUS', trial({ signedDate: 2000 }), { autoRenewStatus: 0, signedDate: 2000 });
    expect(await plan()).toMatchObject({ premium: true, cancelAtPeriodEnd: true });
    await notify('DID_RENEW', tx({ transactionId: 't2', signedDate: 3000 }), { autoRenewStatus: 1, signedDate: 3000 });
    expect(await plan()).toMatchObject({ status: 'active', cancelAtPeriodEnd: false });
    // Late news from before the renewal changes nothing.
    await notify('EXPIRED', trial({ signedDate: 2500, expiresDate: Date.now() - DAY }));
    expect(await plan()).toMatchObject({ status: 'active' });
    const over = tx({ transactionId: 't2', signedDate: 4000, expiresDate: Date.now() - 2 * DAY });
    await notify('DID_FAIL_TO_RENEW', over, { gracePeriodExpiresDate: Date.now() + DAY, signedDate: 4000 });
    expect((await plan()).premium).toBe(true);
    await notify('GRACE_PERIOD_EXPIRED', { ...over, signedDate: 5000 }, { isInBillingRetryPeriod: true });
    expect(await plan()).toMatchObject({ premium: false, status: 'past_due' });
    await notify('EXPIRED', { ...over, signedDate: 6000 });
    expect(await plan()).toMatchObject({ premium: false, status: 'canceled' });
  });

  it('works when Apple’s message comes before the app’s, and ends on a refund', async () => {
    const { db, notify, plan } = setup();
    await notify('SUBSCRIBED', tx());
    expect((await plan()).premium).toBe(true);
    await notify('REFUND', tx({ signedDate: 2000, revocationDate: Date.now() }));
    expect((await plan()).premium).toBe(false);
    expect(db.prepare('SELECT kind, amount_cents, currency FROM transactions ORDER BY amount_cents').all()).toEqual([
      { kind: 'refund', amount_cents: -3999, currency: 'eur' },
      { kind: 'subscription', amount_cents: 3999, currency: 'eur' },
    ]);
  });

  it('switches between yearly and monthly', async () => {
    const { buy, notify, plan } = setup();
    await buy(tx({ productId: 'com.dinnershelf.premium.month' }));
    expect((await plan()).interval).toBe('month');
    await buy(tx({ transactionId: 't2', signedDate: 2000 }));
    await notify('DID_CHANGE_RENEWAL_PREF', tx({ productId: 'com.dinnershelf.premium.month', isUpgraded: true, signedDate: 3000 }));
    expect(await plan()).toMatchObject({ premium: true, interval: 'year' });
  });

  it('belongs to one account: restoring elsewhere is refused, buying again moves it', async () => {
    const { buy, plan } = setup();
    await buy(tx());
    const other = await buy(tx(), 'two');
    expect(other.status).toBe(409);
    expect((await plan('two')).premium).toBe(false);
    await buy(tx({ transactionId: 't2', signedDate: 2000, appAccountToken: U2 }), 'two');
    expect((await plan('two')).premium).toBe(true);
    expect((await plan('one')).premium).toBe(false);
  });

  it('leaves a running Stripe subscription alone and takes over a gift', async () => {
    const { db, buy, notify, plan } = setup();
    const stripeSub = (status: string) =>
      ({
        id: 'sub_1',
        customer: 'cus_1',
        status,
        trial_end: null,
        cancel_at_period_end: false,
        metadata: { userId: U1 },
        items: { data: [{ current_period_end: Math.floor((Date.now() + 30 * DAY) / 1000) }] },
      }) as unknown as Parameters<typeof applySubscription>[1];
    applySubscription(db, stripeSub('active'));
    await buy(tx());
    expect((await plan()).provider).toBe('stripe');
    applySubscription(db, stripeSub('canceled'));
    await buy(tx());
    expect(await plan()).toMatchObject({ premium: true, provider: 'apple' });
    // Old news from Stripe doesn't end Apple's.
    applySubscription(db, stripeSub('canceled'));
    expect(await plan()).toMatchObject({ premium: true, provider: 'apple' });

    ensureGiftPremium(db, U2);
    await buy(tx({ originalTransactionId: 'o2', transactionId: 't9', appAccountToken: U2 }), 'two');
    await notify('EXPIRED', tx({ originalTransactionId: 'o2', appAccountToken: U2, signedDate: 2000, expiresDate: 1 }));
    expect((await plan('two')).premium).toBe(false);
  });

  it('counts real money apart by currency, and nothing from the sandbox', async () => {
    const { db, buy, notify } = setup();
    await buy(trial());
    await notify('DID_RENEW', tx({ transactionId: 't2', signedDate: 2000 }));
    await notify('DID_RENEW', tx({ transactionId: 't2', signedDate: 2000 }));
    await buy(tx({ originalTransactionId: 's', transactionId: 's', environment: 'Sandbox', appAccountToken: U2 }), 'two');
    const f = funnelReport(db, '30d');
    expect(f.revenue).toMatchObject({ grossCents: 0, local: [{ currency: 'eur', cents: 3999 }] });
    expect(f.steps.find((s) => s.name === 'Trial starts')?.value).toBe(1);
    expect(f.steps.find((s) => s.name === 'Paid')?.value).toBe(1);
  });

  it('deletes an account whose old Stripe subscription is long gone', async () => {
    const { db, buy } = setup();
    await buy(tx());
    db.prepare(`UPDATE subscriptions SET stripe_subscription_id = 'sub_old'`).run();
    const cancel = vi.fn(async () => Promise.reject(new Error('No such subscription')));
    await cancelForDeletedUser(db, { subscriptions: { cancel } } as unknown as StripeLike, U1);
    expect(cancel).toHaveBeenCalledWith('sub_old');
  });

  it('refuses what Apple didn’t sign', async () => {
    const real = appleVerifier({ bundleId: 'com.dinnershelf.app', appId: 1 });
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const forged = `${part({ alg: 'ES256', x5c: ['a', 'b', 'c'] })}.${part({ ...tx(), bundleId: 'com.dinnershelf.app' })}.AAAA`;
    await expect(real.transaction(forged)).rejects.toMatchObject({ retry: false });
    // Xcode's local test purchases are unsigned and must not count.
    const xcode = `${part({ alg: 'ES256' })}.${part({ ...tx({ environment: 'Xcode' }), bundleId: 'com.dinnershelf.app' })}.AAAA`;
    await expect(real.transaction(xcode)).rejects.toBeInstanceOf(AppleSignatureError);
  });
});
