import { randomUUID } from 'node:crypto';

import { Hono } from 'hono';
import type Stripe from 'stripe';
import { z } from 'zod';

import { normalizeEmail } from '../auth';
import { nowIso, type Db } from '../db';
import { getPlan, isPremium, saveSubscription } from '../plan';
import { queuePlayInvoice, queuePlayRefund, rememberPlayToken } from '../play-reports';
import { requireUser, type Env } from './account';

export type BillingConfig = {
  /** Stripe Price of Dinner Shelf Premium, yearly (with the free trial). */
  priceId: string | null;
  /** The monthly price, no trial. */
  monthlyPriceId?: string | null;
  /** The landing page's offer: 50% off the first month, a Stripe coupon with duration "once". */
  landingCouponId?: string | null;
  /** The landing page; people who pay there come back to it. */
  siteUrl?: string;
  webhookSecret: string | null;
  /** Public address of this server, for Stripe's return links. */
  publicUrl: string;
  trialDays: number;
  /** The Android app, for purchases through Google Play's external content links. */
  playPackageName?: string;
};

/** The parts of the Stripe client used here, so tests can stand in for Stripe. */
export type StripeLike = {
  customers: { create: (p: Stripe.CustomerCreateParams) => Promise<{ id: string }> };
  checkout: { sessions: { create: (p: Stripe.Checkout.SessionCreateParams) => Promise<{ url: string | null }> } };
  billingPortal: { sessions: { create: (p: Stripe.BillingPortal.SessionCreateParams) => Promise<{ url: string }> } };
  subscriptions: {
    retrieve: (id: string) => Promise<Stripe.Subscription>;
    cancel: (id: string) => Promise<unknown>;
  };
  webhooks: { constructEvent: (body: string, sig: string, secret: string) => Stripe.Event };
  /** Finds the invoice a refunded charge paid, for refunds reported to Google Play. */
  invoicePayments?: {
    list: (p: Stripe.InvoicePaymentListParams) => Promise<{ data: { invoice: string | { id?: string } }[] }>;
  };
};

const iso = (unix: number | null | undefined) => (unix ? new Date(unix * 1000).toISOString() : null);

/** Keeps our copy of a subscription in step with Stripe. */
export function applySubscription(db: Db, sub: Stripe.Subscription) {
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  // Paid on the landing page: no account yet, only the email; signing in with it finds the Premium.
  const userId =
    sub.metadata?.userId ??
    (
      db.prepare('SELECT user_id FROM subscriptions WHERE stripe_customer_id = ?').get(customerId) as
        { user_id: string } | undefined
    )?.user_id ??
    (sub.metadata?.email ? userForEmail(db, sub.metadata.email, 'landing') : undefined);
  if (!userId || !db.prepare('SELECT 1 FROM users WHERE id = ?').get(userId)) return false;
  // A year of Premium given from the admin (promo) isn't undone by news of an old, ended Stripe
  // subscription; a live one replaces the gift.
  const gift = db
    .prepare(
      'SELECT status, trial_end, current_period_end, cancel_at_period_end FROM subscriptions WHERE user_id = ? AND promo = 1',
    )
    .get(userId) as
    | { status: string; trial_end: string | null; current_period_end: string | null; cancel_at_period_end: number }
    | undefined;
  const live = sub.status === 'active' || sub.status === 'trialing';
  if (gift && isPremium(gift) && !live) return false;
  // Newer Stripe API versions keep the period on the subscription item.
  const item = sub.items?.data?.[0] as
    { current_period_end?: number; price?: { recurring?: { interval?: string } | null } } | undefined;
  const legacy = sub as unknown as { current_period_end?: number };
  saveSubscription(db, userId, {
    customerId,
    subscriptionId: sub.id,
    status: sub.status,
    trialEnd: iso(sub.trial_end),
    currentPeriodEnd: iso(item?.current_period_end ?? legacy.current_period_end),
    cancelAtPeriodEnd: sub.cancel_at_period_end,
    interval: item?.price?.recurring?.interval ?? null,
  });
  if (gift) db.prepare('UPDATE subscriptions SET promo = 0 WHERE user_id = ?').run(userId);
  return true;
}

/**
 * Dinner Shelf Premium through Stripe Checkout on the web (allowed for the US App Store).
 * The subscription belongs to the Dinner Shelf account, so it works on every device signed in.
 */
export function billingRoutes({
  db,
  stripe,
  config,
  onPlayReport,
}: {
  db: Db;
  stripe: StripeLike | null;
  config: BillingConfig;
  /** Something was queued for Google Play; send it. */
  onPlayReport?: () => void;
}) {
  const r = new Hono<Env>();
  const ready = () => stripe && config.priceId;

  r.post('/billing/checkout', requireUser(db), async (c) => {
    if (!ready()) return c.json({ ok: false, message: 'Payments aren’t set up yet' }, 503);
    const body = (await c.req.json().catch(() => null)) as { plan?: string; playToken?: unknown } | null;
    // Android, through Google Play's external content links: the token Play issued for this link-out.
    const playToken =
      typeof body?.playToken === 'string' && body.playToken.length > 0 && body.playToken.length <= 4096
        ? body.playToken
        : null;
    const monthly = body?.plan === 'month';
    if (monthly && !config.monthlyPriceId) return c.json({ ok: false, message: 'Monthly isn’t set up yet' }, 503);
    const user = c.get('user');
    const plan = getPlan(db, `user:${user.id}`, user.id);
    if (plan.premium) return c.json({ ok: false, message: 'You already have Premium' }, 409);

    const row = db.prepare('SELECT stripe_customer_id, trial_end FROM subscriptions WHERE user_id = ?').get(user.id) as
      { stripe_customer_id: string | null; trial_end: string | null } | undefined;
    let customer = row?.stripe_customer_id ?? null;
    if (!customer) {
      customer = (await stripe!.customers.create({ email: user.email ?? undefined, metadata: { userId: user.id } })).id;
      db.prepare(
        `INSERT INTO subscriptions (user_id, stripe_customer_id, status, updated_at) VALUES (?, ?, 'none', ?)
         ON CONFLICT (user_id) DO UPDATE SET stripe_customer_id = excluded.stripe_customer_id`,
      ).run(user.id, customer, nowIso());
    }
    // One free week per account, on the yearly plan only.
    const trial = monthly || row?.trial_end ? undefined : config.trialDays;
    const playRef = playToken ? rememberPlayToken(db, user.id, playToken) : null;
    const session = await stripe!.checkout.sessions.create({
      mode: 'subscription',
      customer,
      client_reference_id: user.id,
      line_items: [{ price: monthly ? config.monthlyPriceId! : config.priceId!, quantity: 1 }],
      subscription_data: {
        metadata: { userId: user.id, ...(playRef ? { playRef } : {}) },
        ...(trial ? { trial_period_days: trial } : {}),
      },
      success_url: `${config.publicUrl}/billing/return?status=success`,
      cancel_url: `${config.publicUrl}/billing/return?status=cancel`,
    });
    return c.json({ ok: true, url: session.url, trialDays: trial ?? 0 });
  });

  /**
   * The landing page's offer: Premium by the month, the first month half off, paid right there.
   * There's no account yet; the subscription waits under the email and the app finds it when the
   * person signs in with that email. Only for people who haven't paid for Premium before.
   */
  r.post('/checkout/landing', async (c) => {
    if (!stripe || !config.monthlyPriceId || !config.landingCouponId) {
      return c.json({ ok: false, message: 'Payments aren’t set up yet' }, 503);
    }
    const body = LandingCheckout.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, error: 'invalid_email', message: 'Enter your email' }, 400);
    const email = normalizeEmail(body.data.email);
    const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: string } | undefined;
    if (user && getPlan(db, `user:${user.id}`, user.id).premium) {
      return c.json(
        { ok: false, error: 'already_premium', message: 'This email already has Premium. Sign in to the app with it.' },
        409,
      );
    }
    const paidBefore =
      user &&
      db
        .prepare(`SELECT 1 FROM transactions WHERE user_id = ? AND status = 'paid' AND amount_cents > 0 LIMIT 1`)
        .get(user.id);
    if (paidBefore) {
      return c.json(
        { ok: false, error: 'not_new', message: 'This offer is for new members. You can subscribe in the app.' },
        409,
      );
    }
    const customer = user
      ? (
          db.prepare('SELECT stripe_customer_id FROM subscriptions WHERE user_id = ?').get(user.id) as
            { stripe_customer_id: string | null } | undefined
        )?.stripe_customer_id
      : null;
    const site = (config.siteUrl ?? config.publicUrl).replace(/\/$/, '');
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      ...(customer ? { customer } : { customer_email: email }),
      ...(user ? { client_reference_id: user.id } : {}),
      line_items: [{ price: config.monthlyPriceId, quantity: 1 }],
      discounts: [{ coupon: config.landingCouponId }],
      subscription_data: { metadata: { email, source: 'landing', ...(user ? { userId: user.id } : {}) } },
      success_url: `${site}/?checkout=success`,
      cancel_url: `${site}/?checkout=cancel`,
    });
    return c.json({ ok: true, url: session.url });
  });

  /** "Manage subscription": Stripe's own page to cancel, change card or see invoices. `{ flow: "cancel" }` opens it on cancelling. */
  r.post('/billing/portal', requireUser(db), async (c) => {
    if (!ready()) return c.json({ ok: false, message: 'Payments aren’t set up yet' }, 503);
    const row = db
      .prepare('SELECT stripe_customer_id, stripe_subscription_id FROM subscriptions WHERE user_id = ?')
      .get(c.get('user').id) as
      { stripe_customer_id: string | null; stripe_subscription_id: string | null } | undefined;
    // Premium given without Stripe (the App Review account): a customer of its own, so Stripe's page
    // opens like for everyone instead of an error. The gift itself stays as it is.
    let customer = row?.stripe_customer_id ?? null;
    if (!customer) {
      const user = c.get('user');
      customer = (await stripe!.customers.create({ email: user.email ?? undefined, metadata: { userId: user.id } })).id;
      db.prepare(
        `INSERT INTO subscriptions (user_id, stripe_customer_id, status, updated_at) VALUES (?, ?, 'none', ?)
         ON CONFLICT (user_id) DO UPDATE SET stripe_customer_id = excluded.stripe_customer_id`,
      ).run(user.id, customer, new Date().toISOString());
    }
    const body = (await c.req.json().catch(() => null)) as { flow?: string } | null;
    const returnUrl = `${config.publicUrl}/billing/return?status=portal`;
    // "Cancel subscription" in the app opens Stripe straight on the cancel step.
    const cancel = body?.flow === 'cancel' && row?.stripe_subscription_id;
    const session = await stripe!.billingPortal.sessions.create({
      customer,
      return_url: returnUrl,
      ...(cancel
        ? {
            flow_data: {
              type: 'subscription_cancel',
              subscription_cancel: { subscription: row!.stripe_subscription_id! },
              after_completion: { type: 'redirect', redirect: { return_url: returnUrl } },
            },
          }
        : {}),
    });
    return c.json({ ok: true, url: session.url });
  });

  /** Where Stripe sends people back; hands over to the app. */
  r.get('/billing/return', (c) => {
    const status = ['success', 'cancel', 'portal'].includes(c.req.query('status') ?? '')
      ? c.req.query('status')
      : 'cancel';
    const app = `dinnershelf://billing?status=${status}`;
    return c.html(`<!doctype html><html><head><meta name="viewport" content="width=device-width">
<meta http-equiv="refresh" content="0;url=${app}"><title>Dinner Shelf</title></head>
<body style="font-family:-apple-system,sans-serif;padding:40px 24px;text-align:center">
<p>${status === 'success' ? 'You’re all set.' : 'Back to Dinner Shelf.'}</p><p><a href="${app}">Return to Dinner Shelf</a></p></body></html>`);
  });

  r.post('/billing/webhook', async (c) => {
    if (!stripe || !config.webhookSecret) return c.json({ ok: false }, 503);
    const body = await c.req.text();
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(body, c.req.header('stripe-signature') ?? '', config.webhookSecret);
    } catch {
      return c.json({ ok: false, message: 'Bad signature' }, 400);
    }
    switch (event.type) {
      case 'checkout.session.completed': {
        const s = event.data.object;
        const subId = typeof s.subscription === 'string' ? s.subscription : s.subscription?.id;
        if (subId) applySubscription(db, await stripe.subscriptions.retrieve(subId));
        break;
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        applySubscription(db, event.data.object);
        recordTrialStart(db, event.data.object);
        break;
      // Money movements, for the admin's payments and revenue (A2).
      case 'invoice.paid':
        recordInvoice(db, event.data.object, 'paid');
        if (queuePlayInvoice(db, event.data.object, config.playPackageName ?? 'com.dinnershelf.app')) onPlayReport?.();
        break;
      case 'invoice.payment_failed':
        recordInvoice(db, event.data.object, 'failed');
        break;
      case 'charge.refunded': {
        const charge = event.data.object;
        recordRefund(db, charge);
        const invoiceId = await invoiceOfCharge(stripe, charge);
        if (
          invoiceId &&
          queuePlayRefund(db, invoiceId, charge.amount_refunded, event.created, config.playPackageName ?? 'com.dinnershelf.app')
        )
          onPlayReport?.();
        break;
      }
    }
    return c.json({ ok: true });
  });

  return r;
}

/** The invoice a charge paid, through its payment intent; null when there is none. */
async function invoiceOfCharge(stripe: StripeLike, charge: Stripe.Charge): Promise<string | null> {
  const pi = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
  if (!pi || !stripe.invoicePayments) return null;
  try {
    const { data } = await stripe.invoicePayments.list({ payment: { type: 'payment_intent', payment_intent: pi }, limit: 1 });
    const inv = data[0]?.invoice;
    return (typeof inv === 'string' ? inv : inv?.id) ?? null;
  } catch {
    return null;
  }
}

const LandingCheckout = z.object({ email: z.string().trim().email().max(300) });

function userIdByEmail(db: Db, email: string): string | null {
  const row = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizeEmail(email)) as
    { id: string } | undefined;
  return row?.id ?? null;
}

/** The account for this email, made now if there isn't one (Premium bought before signing up). */
function userForEmail(db: Db, raw: string, acquisition: string): string {
  const email = normalizeEmail(raw);
  const known = userIdByEmail(db, email);
  if (known) return known;
  const id = randomUUID();
  db.prepare('INSERT INTO users (id, email, name, created_at, acquisition) VALUES (?, ?, NULL, ?, ?)').run(
    id,
    email,
    nowIso(),
    acquisition,
  );
  return id;
}

const customerOf = (x: string | { id: string } | null | undefined) => (typeof x === 'string' ? x : (x?.id ?? null));

function userForCustomer(db: Db, customerId: string | null): string | null {
  if (!customerId) return null;
  const row = db.prepare('SELECT user_id FROM subscriptions WHERE stripe_customer_id = ?').get(customerId) as
    { user_id: string } | undefined;
  return row?.user_id ?? null;
}

/** A trial's start, once per subscription: the admin's funnel counts trials from these. */
export function recordTrialStart(db: Db, sub: Stripe.Subscription) {
  if (!sub.trial_start && sub.status !== 'trialing') return;
  const at = iso(sub.trial_start ?? sub.created) ?? nowIso();
  db.prepare(
    `INSERT OR IGNORE INTO transactions (id, user_id, kind, status, amount_cents, net_cents, currency, description, at)
     VALUES (?, ?, 'trial_start', 'trialing', 0, 0, ?, 'Free trial started', ?)`,
  ).run(
    `trial_${sub.id}`,
    sub.metadata?.userId ?? userForCustomer(db, customerOf(sub.customer)),
    sub.currency ?? 'usd',
    at,
  );
}

/**
 * A paid or failed invoice. The first paid one after a trial is "trial_converted", later ones
 * "renewal"; zero-amount invoices (the trial itself) aren't money and are skipped.
 */
export function recordInvoice(db: Db, invoice: Stripe.Invoice, status: 'paid' | 'failed') {
  const amount = status === 'paid' ? invoice.amount_paid : invoice.amount_due;
  if (!amount || !invoice.id) return;
  const userId =
    userForCustomer(db, customerOf(invoice.customer)) ??
    (invoice.customer_email ? userIdByEmail(db, invoice.customer_email) : null);
  const earlier = userId
    ? (db
        .prepare(
          `SELECT kind FROM transactions WHERE user_id = ? AND id != ? AND (status = 'paid' OR kind = 'trial_start')`,
        )
        .all(userId, invoice.id) as { kind: string }[])
    : [];
  const paidBefore = earlier.some((t) => t.kind !== 'trial_start');
  const hadTrial = earlier.some((t) => t.kind === 'trial_start');
  const kind = paidBefore ? 'renewal' : hadTrial ? 'trial_converted' : 'subscription';
  db.prepare(
    `INSERT INTO transactions (id, user_id, kind, status, amount_cents, net_cents, currency, description, at)
     VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET status = excluded.status, amount_cents = excluded.amount_cents`,
  ).run(
    invoice.id,
    userId,
    kind,
    status,
    amount,
    invoice.currency ?? 'usd',
    invoice.number ?? null,
    iso(invoice.status_transitions?.paid_at ?? invoice.created) ?? nowIso(),
  );
}

/** A refund: a negative movement against the charge. */
export function recordRefund(db: Db, charge: Stripe.Charge) {
  if (!charge.amount_refunded) return;
  db.prepare(
    `INSERT INTO transactions (id, user_id, kind, status, amount_cents, net_cents, currency, description, at)
     VALUES (?, ?, 'refund', 'refunded', ?, NULL, ?, 'Refund', ?)
     ON CONFLICT (id) DO UPDATE SET amount_cents = excluded.amount_cents`,
  ).run(
    `re_${charge.id}`,
    userForCustomer(db, customerOf(charge.customer)),
    -charge.amount_refunded,
    charge.currency ?? 'usd',
    nowIso(),
  );
}

/** Account deletion ends the subscription too, so nobody is billed for an account that's gone. */
export async function cancelForDeletedUser(db: Db, stripe: StripeLike | null, userId: string) {
  const row = db.prepare('SELECT stripe_subscription_id, status FROM subscriptions WHERE user_id = ?').get(userId) as
    { stripe_subscription_id: string | null; status: string } | undefined;
  if (!stripe || !row?.stripe_subscription_id || row.status === 'canceled') return;
  await stripe.subscriptions.cancel(row.stripe_subscription_id);
}
