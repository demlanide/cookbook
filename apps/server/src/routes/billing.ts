import { randomUUID } from 'node:crypto';

import { Hono } from 'hono';
import type Stripe from 'stripe';
import { z } from 'zod';

import { APPLE_PRODUCTS, appleOwner, AppleSignatureError, applyApple, recordApple, type AppleVerifier } from '../apple-iap';
import { normalizeEmail } from '../auth';
import { nowIso, type Db } from '../db';
import type { Ga4Send } from '../ga4';
import type { CapiSend } from '../meta-capi';
import {
  ARMS,
  lifetimeSeats,
  lifetimeSold,
  OFFER_PLANS,
  offerEndsAt,
  offerOpen,
  offerStatus,
  type OfferConfig,
} from '../offer';
import { getPlan, isPremium, paidKind, saveSubscription } from '../plan';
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
  /** Founding offer (/start pages): 50% off the first year, a Stripe coupon with duration "once". */
  foundingCouponId?: string | null;
  /** Founding offer: the one-time Lifetime price. */
  lifetimePriceId?: string | null;
  offerEndsAt?: string;
  lifetimeSeats?: number;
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
  // Lifetime never ends: news of any subscription (an old one, a stray one) leaves it as it is.
  const lifetime = db
    .prepare(`SELECT 1 FROM subscriptions WHERE user_id = ? AND interval = 'lifetime' AND status = 'active'`)
    .get(userId);
  if (lifetime) return false;
  // A year of Premium given from the admin (promo), or one bought through Apple, isn't undone by news
  // of an old, ended Stripe subscription; a live one replaces it.
  const gift = db
    .prepare(
      'SELECT status, trial_end, current_period_end, cancel_at_period_end FROM subscriptions WHERE user_id = ? AND (promo = 1 OR provider = \'apple\')',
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
  apple,
  onPlayReport,
  sendPurchase,
  sendGa4Purchase,
}: {
  db: Db;
  stripe: StripeLike | null;
  config: BillingConfig;
  /** Checks what Apple signed: purchases outside the US App Store. */
  apple: AppleVerifier;
  /** Something was queued for Google Play; send it. */
  onPlayReport?: () => void;
  /** Meta Conversions API, for purchases from the /start pages; null when it isn't set up. */
  sendPurchase?: CapiSend | null;
  /** GA4 Measurement Protocol, for the same purchases; null when it isn't set up. */
  sendGa4Purchase?: Ga4Send | null;
}) {
  const r = new Hono<Env>();
  const ready = () => stripe && config.priceId;
  const site = () => (config.siteUrl ?? config.publicUrl).replace(/\/$/, '');

  /** A paid Checkout from the /start pages: Lifetime is granted, the purchase counted and sent to Meta and GA4. */
  const checkoutPaid = (s: Stripe.Checkout.Session, eventTime: number) => {
    if (s.payment_status !== 'paid' || s.metadata?.source !== 'start') return;
    if (s.mode === 'payment' && s.metadata.plan === 'lifetime') grantLifetime(db, s, lifetimeSeats(config));
    if (!recordOfferPurchase(db, s)) return;
    const m = s.metadata;
    if (m.consent !== 'true' || !m.event_id) return;
    if (sendGa4Purchase && (s.amount_total ?? 0) > 0) {
      void sendGa4Purchase({
        eventId: m.event_id,
        eventTime,
        valueCents: s.amount_total!,
        currency: s.currency ?? 'usd',
        plan: m.plan,
        arm: m.arm,
        ad: m.utm_content,
        clientId: m.ga_cid,
        sessionId: m.ga_sid,
      });
    }
    if (!sendPurchase || !m.email) return;
    void sendPurchase({
      eventId: m.event_id,
      eventTime,
      sourceUrl: `${site()}/start/${m.arm}/`,
      email: m.email,
      valueCents: s.amount_total ?? 0,
      currency: s.currency ?? 'usd',
      fbp: m.fbp,
      fbc: m.fbc,
      plan: m.plan,
    });
  };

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
    const buyer = newBuyer(db, email);
    if (!buyer.ok) return c.json(buyer, 409);
    const { user, customer } = buyer;
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      ...(customer ? { customer } : { customer_email: email }),
      ...(user ? { client_reference_id: user.id } : {}),
      line_items: [{ price: config.monthlyPriceId, quantity: 1 }],
      discounts: [{ coupon: config.landingCouponId }],
      subscription_data: { metadata: { email, source: 'landing', ...(user ? { userId: user.id } : {}) } },
      success_url: `${site()}/?checkout=success`,
      cancel_url: `${site()}/?checkout=cancel`,
    });
    return c.json({ ok: true, url: session.url });
  });

  /**
   * The founding offer's pages (/start/<arm>/): Year (half off the first year), Lifetime (one
   * payment, a limited number of seats) or Month (the landing's first month half off), for an email
   * like /checkout/landing. Year and Lifetime close at the offer's end; Lifetime also when the
   * seats are gone. The arm, UTMs and the pixel's event id ride along to the webhook.
   */
  r.post('/checkout/start', async (c) => {
    const raw = (await c.req.json().catch(() => null)) as unknown;
    const body = StartCheckout.parse(raw && typeof raw === 'object' ? raw : {});
    if (!body.email) return c.json({ ok: false, error: 'invalid_email', message: 'Enter your email' }, 400);
    if (!body.plan || !body.arm) return c.json({ ok: false, error: 'invalid_plan', message: 'Choose a plan' }, 400);
    const { plan, arm } = body;
    const price = { year: config.priceId, lifetime: config.lifetimePriceId, month: config.monthlyPriceId }[plan];
    const coupon = plan === 'year' ? config.foundingCouponId : plan === 'month' ? config.landingCouponId : null;
    if (!stripe || !price || (plan !== 'lifetime' && !coupon)) {
      return c.json({ ok: false, error: 'unavailable', message: 'Payments aren’t set up yet' }, 503);
    }
    if (plan !== 'month' && !offerOpen(config)) {
      return c.json({ ok: false, error: 'offer_closed', message: 'The founding offer has ended.' }, 409);
    }
    if (plan === 'lifetime' && lifetimeSold(db) >= lifetimeSeats(config)) {
      return c.json({ ok: false, error: 'sold_out', message: 'All Lifetime seats are taken.' }, 409);
    }
    const email = normalizeEmail(body.email);
    const buyer = newBuyer(db, email);
    if (!buyer.ok) return c.json(buyer, 409);
    const { user, customer } = buyer;

    const metadata: Record<string, string> = { email, source: 'start', arm, plan, event_id: body.event_id };
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'fbp', 'fbc', 'ga_cid', 'ga_sid'] as const) {
      if (body[k] && (body.consent || !k.startsWith('ga_'))) metadata[k] = body[k];
    }
    metadata.consent = body.consent ? 'true' : 'false';
    if (user) metadata.userId = user.id;
    const common = {
      ...(customer ? { customer } : { customer_email: email }),
      ...(user ? { client_reference_id: user.id } : {}),
      line_items: [{ price, quantity: 1 }],
      metadata,
      // An open Checkout page can't be paid after the offer ends (Stripe allows 30 min to 24 h).
      ...(plan === 'month' ? {} : { expires_at: sessionExpiry(config) }),
      success_url: `${site()}/start/${arm}/?checkout=success&plan=${plan}&eid=${encodeURIComponent(body.event_id)}`,
      cancel_url: `${site()}/start/${arm}/?checkout=cancel`,
    };
    const session = await stripe.checkout.sessions.create(
      plan === 'lifetime'
        ? {
            ...common,
            mode: 'payment',
            ...(customer ? {} : { customer_creation: 'always' }),
            payment_intent_data: { metadata },
          }
        : { ...common, mode: 'subscription', discounts: [{ coupon: coupon! }], subscription_data: { metadata } },
    );
    return c.json({ ok: true, url: session.url });
  });

  /** What the /start pages show: open or not, the end, and the Lifetime seats left. */
  r.get('/offer/status', (c) => {
    c.header('cache-control', 'public, max-age=30');
    return c.json(offerStatus(db, config));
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

  /**
   * A purchase (or "Restore") from the app through Apple: the signed transaction StoreKit gave it.
   * The app finishes the transaction only after a 200, so nothing paid for is lost on the way.
   */
  r.post('/billing/apple', requireUser(db), async (c) => {
    const body = (await c.req.json().catch(() => null)) as { transaction?: unknown } | null;
    const jws = typeof body?.transaction === 'string' && body.transaction.length < 20_000 ? body.transaction : null;
    if (!jws) return c.json({ ok: false, message: 'No transaction' }, 400);
    const user = c.get('user');
    try {
      const tx = await apple.transaction(jws);
      if (!APPLE_PRODUCTS[tx.productId ?? '']) return c.json({ ok: false, message: 'Not a Premium purchase' }, 400);
      if (applyApple(db, user.id, tx) === 'taken')
        return c.json(
          {
            ok: false,
            error: 'other_account',
            message: 'This Apple subscription belongs to another Dinner Shelf account. Sign in with that one.',
          },
          409,
        );
      recordApple(db, user.id, tx);
    } catch (err) {
      if (!(err instanceof AppleSignatureError)) throw err;
      return c.json({ ok: false, message: 'Couldn’t confirm the purchase with Apple. Try again.' }, err.retry ? 503 : 400);
    }
    return c.json({ ok: true, plan: getPlan(db, `user:${user.id}`, user.id) });
  });

  /** App Store Server Notifications (version 2); the address is set in App Store Connect. Anything but a 200 is sent again. */
  r.post('/billing/apple/notifications', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { signedPayload?: unknown } | null;
    if (typeof body?.signedPayload !== 'string') return c.json({ ok: false }, 400);
    try {
      const n = await apple.notification(body.signedPayload);
      const owner = n.transaction ? appleOwner(db, n.transaction) : null;
      if (n.transaction && owner) {
        applyApple(db, owner, n.transaction, n.renewal);
        recordApple(db, owner, n.transaction, n.type);
      }
    } catch (err) {
      if (!(err instanceof AppleSignatureError)) throw err;
      return c.json({ ok: false }, err.retry ? 503 : 400);
    }
    return c.json({ ok: true });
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
        checkoutPaid(s, event.created);
        break;
      }
      // Paid later than the Checkout itself (bank debits and other delayed methods).
      case 'checkout.session.async_payment_succeeded':
        checkoutPaid(event.data.object, event.created);
        break;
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
        const paymentIntent = idOf(charge.payment_intent);
        // Fully refunded: Lifetime ends and its seat is free again. Partial refunds keep it.
        if (charge.refunded && paymentIntent) revokeLifetime(db, paymentIntent);
        const invoiceId = await invoiceOfCharge(stripe, charge);
        if (charge.refunded) markOfferRefunded(db, [paymentIntent, invoiceId]);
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

/** Tracking fields go into Stripe metadata (500 characters a value): malformed ones are dropped, never the sale. */
const tag = (n: number) =>
  z
    .string()
    .trim()
    .transform((v) => v.slice(0, n) || undefined)
    .optional()
    .catch(undefined);
const fbCookie = z
  .string()
  .regex(/^fb\.\d+\.\d+\.[^\s]{1,400}$/)
  .optional()
  .catch(undefined);
const StartCheckout = z.object({
  email: z.string().trim().email().max(300).nullable().catch(null),
  plan: z.enum(OFFER_PLANS).nullable().catch(null),
  arm: z.enum(ARMS).nullable().catch(null),
  utm_source: tag(100),
  utm_medium: tag(100),
  utm_campaign: tag(100),
  utm_content: tag(100),
  event_id: z
    .string()
    .regex(/^[A-Za-z0-9_.:-]{6,100}$/)
    .catch(() => randomUUID()),
  fbp: fbCookie,
  fbc: fbCookie,
  ga_cid: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/).optional().catch(undefined),
  ga_sid: z.string().regex(/^\d{1,20}$/).optional().catch(undefined),
  consent: z.boolean().catch(false),
});

/**
 * Someone paying on the web by email, before or without an account. Refused when the email already
 * has Premium or paid for it before: the web offers are for new members.
 */
function newBuyer(
  db: Db,
  email: string,
):
  | { ok: false; error: 'already_premium' | 'not_new'; message: string }
  | { ok: true; user: { id: string } | undefined; customer: string | null } {
  const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: string } | undefined;
  if (user && getPlan(db, `user:${user.id}`, user.id).premium) {
    return {
      ok: false,
      error: 'already_premium',
      message: 'This email already has Premium. Sign in to the app with it.',
    };
  }
  const paidBefore =
    user &&
    db
      .prepare(`SELECT 1 FROM transactions WHERE user_id = ? AND status = 'paid' AND amount_cents > 0 LIMIT 1`)
      .get(user.id);
  if (paidBefore) {
    return { ok: false, error: 'not_new', message: 'This offer is for new members. You can subscribe in the app.' };
  }
  const customer = user
    ? ((
        db.prepare('SELECT stripe_customer_id FROM subscriptions WHERE user_id = ?').get(user.id) as
          { stripe_customer_id: string | null } | undefined
      )?.stripe_customer_id ?? null)
    : null;
  return { ok: true, user, customer };
}

/** Unix seconds: the offer's end, kept within the 30 minutes to 24 hours Stripe allows. */
function sessionExpiry(cfg: OfferConfig, now = Date.now()) {
  const s = Math.floor(now / 1000);
  const end = Math.floor(offerEndsAt(cfg).getTime() / 1000);
  return Math.min(s + 86_400, Math.max(s + 31 * 60, end));
}

const idOf = (x: string | { id: string } | null | undefined) => (typeof x === 'string' ? x : (x?.id ?? null));

/**
 * Lifetime, paid once: Premium with no end, on the account for the email (made now if there isn't
 * one). Stored as an active subscription row with no period end and interval "lifetime", which
 * isPremium already reads as Premium; applySubscription leaves such a row alone. The "lifetime"
 * transaction is the seat. Once per payment: a repeated webhook changes nothing.
 */
export function grantLifetime(db: Db, s: Stripe.Checkout.Session, seats: number): boolean {
  const email = s.metadata?.email ?? s.customer_details?.email;
  if (!email) {
    console.error('lifetime purchase without an email', s.id);
    return false;
  }
  const known = s.metadata?.userId && db.prepare('SELECT 1 FROM users WHERE id = ?').get(s.metadata.userId);
  const userId = known ? s.metadata!.userId : userForEmail(db, email, 'landing');
  const granted = db.transaction(() => {
    const fresh = db
      .prepare(
        `INSERT OR IGNORE INTO transactions (id, user_id, kind, status, amount_cents, net_cents, currency, description, at)
         VALUES (?, ?, 'lifetime', 'paid', ?, NULL, ?, 'Lifetime', ?)`,
      )
      .run(`lifetime_${idOf(s.payment_intent) ?? s.id}`, userId, s.amount_total ?? 0, s.currency ?? 'usd', nowIso());
    if (fresh.changes === 0) return false;
    const live = db
      .prepare(
        `SELECT stripe_subscription_id FROM subscriptions WHERE user_id = ? AND status IN ('active', 'trialing')
         AND stripe_subscription_id IS NOT NULL`,
      )
      .get(userId) as { stripe_subscription_id: string } | undefined;
    if (live) {
      console.warn(
        `lifetime bought on an account with a live subscription (${live.stripe_subscription_id}); cancel it in Stripe`,
      );
    }
    db.prepare(
      `INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status, trial_end,
         current_period_end, cancel_at_period_end, interval, promo, updated_at)
       VALUES (?, ?, NULL, 'active', NULL, NULL, 0, 'lifetime', 0, ?)
       ON CONFLICT (user_id) DO UPDATE SET
         stripe_customer_id = coalesce(excluded.stripe_customer_id, stripe_customer_id),
         stripe_subscription_id = NULL, status = 'active', trial_end = NULL, current_period_end = NULL,
         cancel_at_period_end = 0, interval = 'lifetime', promo = 0, updated_at = excluded.updated_at`,
    ).run(userId, idOf(s.customer), nowIso());
    return true;
  })();
  if (!granted) return false;
  // Seats are checked when Checkout opens; two people can still pay for the last one.
  const sold = lifetimeSold(db);
  if (sold > seats) console.warn(`lifetime seats oversold: ${sold} of ${seats} (session ${s.id}); granted anyway`);
  return true;
}

/** A fully refunded Lifetime payment: Premium ends and the seat is free again. */
export function revokeLifetime(db: Db, paymentIntent: string): boolean {
  const id = `lifetime_${paymentIntent}`;
  const row = db
    .prepare(`SELECT user_id FROM transactions WHERE id = ? AND kind = 'lifetime' AND status = 'paid'`)
    .get(id) as { user_id: string | null } | undefined;
  if (!row) return false;
  db.transaction(() => {
    db.prepare(`UPDATE transactions SET status = 'refunded' WHERE id = ?`).run(id);
    if (row.user_id) {
      db.prepare(
        `UPDATE subscriptions SET status = 'canceled', interval = NULL, current_period_end = ?, updated_at = ?
         WHERE user_id = ? AND interval = 'lifetime'`,
      ).run(nowIso(), nowIso(), row.user_id);
    }
  })();
  return true;
}

/** A paid Checkout from the /start pages, once per session; false when it was already counted. */
export function recordOfferPurchase(db: Db, s: Stripe.Checkout.Session): boolean {
  const m = s.metadata ?? {};
  if (m.source !== 'start' || !m.arm || !m.plan) return false;
  const userId = m.userId ?? (m.email ? userIdByEmail(db, m.email) : null);
  return (
    db
      .prepare(
        `INSERT OR IGNORE INTO offer_purchases (session_id, at, user_id, arm, plan, utm_source, utm_medium, utm_campaign,
           utm_content, amount_cents, currency, payment_ref)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        s.id,
        nowIso(),
        userId,
        m.arm,
        m.plan,
        m.utm_source ?? null,
        m.utm_medium ?? null,
        m.utm_campaign ?? null,
        m.utm_content ?? null,
        s.amount_total ?? 0,
        s.currency ?? 'usd',
        s.mode === 'payment' ? idOf(s.payment_intent) : idOf(s.invoice),
      ).changes === 1
  );
}

function markOfferRefunded(db: Db, refs: (string | null)[]) {
  const upd = db.prepare('UPDATE offer_purchases SET refunded = 1 WHERE payment_ref = ?');
  for (const ref of refs) if (ref) upd.run(ref);
}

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

const customerOf = idOf;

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
  const kind = paidKind(db, userId, invoice.id);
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
  const row = db.prepare('SELECT stripe_subscription_id, status, provider FROM subscriptions WHERE user_id = ?').get(userId) as
    { stripe_subscription_id: string | null; status: string; provider: string | null } | undefined;
  if (!stripe || !row?.stripe_subscription_id || row.status === 'canceled') return;
  // On Apple's subscription now: the Stripe one is most likely long over, which mustn't stop the deletion.
  if (row.provider === 'apple') return void (await stripe.subscriptions.cancel(row.stripe_subscription_id).catch(() => {}));
  await stripe.subscriptions.cancel(row.stripe_subscription_id);
}
