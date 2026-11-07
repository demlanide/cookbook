// Sets up Stripe for Dinner Shelf with the key in apps/server/.env (STRIPE_SECRET_KEY):
// the Premium product and its yearly and monthly prices, the landing page's coupon, the webhook,
// and the customer portal (with cancelling). Safe to run again: it finds what already exists.
//
//   node scripts/stripe-setup.mjs
//
// The price and coupon ids, and the webhook's signing secret (Stripe shows it only when the
// webhook is created), are added to .env. Nothing secret is printed.
import { readFileSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import Stripe from 'stripe';

const here = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.join(here, '..', '.env');
const env = Object.fromEntries(
  readFileSync(envFile, 'utf8')
    .split('\n')
    .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].trim().replace(/^["']|["']$/g, '')]),
);
const key = env.STRIPE_SECRET_KEY;
if (!key) throw new Error('STRIPE_SECRET_KEY is missing in .env');

const API = 'https://api.dinnershelf.com';
const SITE = 'https://dinnershelf.com';
const EVENTS = [
  'checkout.session.completed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.paid',
  'invoice.payment_failed',
  'charge.refunded',
];

const stripe = new Stripe(key);
const log = (...a) => console.log(...a);
let webhookSecret = null;

const balance = await stripe.balance.retrieve();
log(`Mode: ${balance.livemode ? 'LIVE' : 'test'}`);

// Product
const products = await stripe.products.search({ query: "metadata['app']:'dinnershelf'" });
const product =
  products.data[0] ??
  (await stripe.products.create({
    name: 'Dinner Shelf Premium',
    description: 'Unlimited AI imports, food logging and nutrition estimates.',
    metadata: { app: 'dinnershelf' },
  }));
log(`Product: ${product.id}${products.data[0] ? ' (existing)' : ' (created)'}`);

// Prices, found again by their lookup keys
async function price(lookupKey, amount, interval) {
  const found = await stripe.prices.list({ lookup_keys: [lookupKey], active: true });
  if (found.data[0]) return [found.data[0], false];
  const created = await stripe.prices.create({
    product: product.id,
    currency: 'usd',
    unit_amount: amount,
    recurring: { interval },
    lookup_key: lookupKey,
    nickname: interval === 'year' ? 'Yearly' : 'Monthly',
  });
  return [created, true];
}
const [yearly, newYearly] = await price('dinnershelf_premium_yearly', 3999, 'year');
const [monthly, newMonthly] = await price('dinnershelf_premium_monthly', 899, 'month');
log(`Yearly $39.99: ${yearly.id}${newYearly ? ' (created)' : ' (existing)'}`);
log(`Monthly $8.99: ${monthly.id}${newMonthly ? ' (created)' : ' (existing)'}`);

// The landing page's welcome offer: half off the first payment.
const COUPON = 'DS_LANDING_HALF_OFF';
let coupon;
try {
  coupon = await stripe.coupons.retrieve(COUPON);
  log(`Coupon: ${coupon.id} (existing)`);
} catch {
  coupon = await stripe.coupons.create({
    id: COUPON,
    name: 'Half off your first month',
    percent_off: 50,
    duration: 'once',
    applies_to: { products: [product.id] },
  });
  log(`Coupon: ${coupon.id} (created)`);
}

// Webhook
const url = `${API}/billing/webhook`;
const hooks = await stripe.webhookEndpoints.list({ limit: 100 });
const existing = hooks.data.find((h) => h.url === url);
if (existing) {
  await stripe.webhookEndpoints.update(existing.id, { enabled_events: EVENTS });
  log(`Webhook: ${existing.id} (existing; its signing secret is only in the Stripe dashboard)`);
} else {
  const hook = await stripe.webhookEndpoints.create({
    url,
    enabled_events: EVENTS,
    description: 'Dinner Shelf server',
  });
  log(`Webhook: ${hook.id} (created)`);
  webhookSecret = hook.secret;
}

// Customer portal: cancel, change card, see invoices.
const portal = {
  business_profile: {
    headline: 'Dinner Shelf Premium',
    privacy_policy_url: `${SITE}/privacy`,
    terms_of_service_url: `${SITE}/terms`,
  },
  features: {
    subscription_cancel: {
      enabled: true,
      mode: 'at_period_end',
      cancellation_reason: {
        enabled: true,
        options: ['too_expensive', 'unused', 'missing_features', 'switched_service', 'other'],
      },
    },
    payment_method_update: { enabled: true },
    invoice_history: { enabled: true },
    customer_update: { enabled: true, allowed_updates: ['email'] },
  },
  default_return_url: `${API}/billing/return`,
};
const configs = await stripe.billingPortal.configurations.list({ is_default: true, limit: 1 });
if (configs.data[0]) {
  await stripe.billingPortal.configurations.update(configs.data[0].id, portal);
  log(`Customer portal: ${configs.data[0].id} (default, updated: cancelling on)`);
} else {
  const created = await stripe.billingPortal.configurations.create(portal);
  log(`Customer portal: ${created.id} (created${created.is_default ? ', default' : ', NOT default'})`);
}

// Ids into .env (not secrets).
const have = readFileSync(envFile, 'utf8');
const lines = [
  ['STRIPE_PRICE_ID', yearly.id],
  ['STRIPE_PRICE_MONTHLY_ID', monthly.id],
  ['STRIPE_LANDING_COUPON_ID', coupon.id],
  ...(webhookSecret ? [['STRIPE_WEBHOOK_SECRET', webhookSecret]] : []),
].filter(([k]) => !new RegExp(`^${k}=`, 'm').test(have));
if (lines.length) {
  appendFileSync(envFile, `${have.endsWith('\n') ? '' : '\n'}${lines.map(([k, v]) => `${k}=${v}`).join('\n')}\n`);
}
log(`Added to .env: ${lines.map(([k]) => k).join(', ') || 'nothing (already there)'}`);
