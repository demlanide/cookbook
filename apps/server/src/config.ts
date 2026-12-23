import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Server settings from the environment. ANTHROPIC_API_KEY is read by the SDK itself. */
export const config = {
  port: Number(process.env.PORT ?? 8787),
  /** Cheapest current Claude model; recipe extraction is a simple, well-specified task. */
  extractModel: process.env.DS_EXTRACT_MODEL ?? 'claude-haiku-5-5',
  /** How we introduce ourselves to Open Food Facts, which asks for an app name and a contact. */
  productsUserAgent: process.env.DS_PRODUCTS_USER_AGENT || 'recipe-app/1.0',
  whisperModel: process.env.DS_WHISPER_MODEL ?? path.join(root, 'models', 'ggml-base.bin'),
  /** Longer videos are rarely single recipes and cost more to read. */
  maxVideoSeconds: Number(process.env.DS_MAX_VIDEO_SECONDS ?? 600),
  /** SQLite file with accounts, Discover and synced libraries. */
  dbPath: process.env.DS_DB ?? path.join(root, 'data', 'dinnershelf.db'),
  /** Where synced recipe photos are kept. */
  dataDir: process.env.DS_DATA_DIR ?? path.join(root, 'data'),
  /** Sign in with Apple tokens must be issued for this app. */
  appleBundleId: process.env.DS_APPLE_BUNDLE_ID ?? 'com.dinnershelf.app',
  /** The app's Apple ID in App Store Connect (public); Apple signs purchases for it. */
  appleAppId: Number(process.env.DS_APPLE_APP_ID || 6831851047),
  /** Sign in with Google (Android): the OAuth client IDs its ID tokens may be issued for, comma-separated. Public; our web client by default. */
  googleClientIds: (process.env.DS_GOOGLE_CLIENT_IDS ?? '187651527260-nkg5jlqfkj8e911mpj5vulmud6hlka0h.apps.googleusercontent.com').split(',').map((s) => s.trim()).filter(Boolean),
  /** Unlocks the /admin routes (claims, Edits). Unset: admin is off. */
  adminToken: process.env.DS_ADMIN_TOKEN ?? null,
  /** Public address of this server, e.g. https://api.dinnershelf.com; Stripe sends people back here. */
  publicUrl: process.env.DS_PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 8787}`,
  stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? null,
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? null,
  /** Price of Dinner Shelf Premium ($39.99 a year) in the Stripe dashboard. */
  stripePriceId: process.env.STRIPE_PRICE_ID ?? null,
  /** The monthly price ($8.99 a month, no trial). */
  stripeMonthlyPriceId: process.env.STRIPE_PRICE_MONTHLY_ID ?? null,
  /** The landing page's offer: a Stripe coupon for 50% off, once (the first month). */
  stripeLandingCouponId: process.env.STRIPE_LANDING_COUPON_ID ?? null,
  /** Founding offer: the one-time Lifetime price ($59). */
  stripeLifetimePriceId: process.env.STRIPE_PRICE_LIFETIME_ID || null,
  /** Founding offer: 50% off the first year, a Stripe coupon with duration "once". */
  stripeFoundingCouponId: process.env.STRIPE_FOUNDING_COUPON_ID || null,
  /** When the founding offer closes (ISO time); Year and Lifetime checkouts are refused after it. */
  offerEndsAt: process.env.DS_OFFER_ENDS_AT || '2027-01-05T07:59:00Z',
  /** How many Lifetime seats the founding offer sells. */
  lifetimeSeats: Number(process.env.DS_LIFETIME_SEATS || 500),
  /** Meta Conversions API: the pixel (dataset) and its access token (secret). Off unless both are set. */
  metaPixelId: process.env.META_PIXEL_ID || null,
  metaCapiToken: process.env.META_CAPI_TOKEN || null,
  /** GA4 Measurement Protocol: the web stream's measurement id and its API secret (secret). Off unless both are set. */
  ga4MeasurementId: process.env.GA4_MEASUREMENT_ID || null,
  ga4ApiSecret: process.env.GA4_API_SECRET || null,
  /**
   * Google Play Developer API service account (JSON, or the JSON base64-encoded), to report Android
   * purchases made through Play's external content links. Secret. Unset: nothing is reported.
   */
  playServiceAccount: process.env.PLAY_SERVICE_ACCOUNT_JSON ?? null,
  /** The Android app those purchases belong to. */
  playPackageName: process.env.DS_PLAY_PACKAGE ?? 'com.dinnershelf.app',
  /** The landing page, e.g. https://dinnershelf.com; Stripe sends people paying there back to it. */
  siteUrl: process.env.DS_SITE_URL ?? `http://localhost:${process.env.PORT ?? 8787}`,
};

/**
 * The demo account for Apple's App Review: signing in with DS_REVIEW_EMAIL takes the fixed
 * DS_REVIEW_CODE (6 digits) instead of an emailed one, and comes with Premium. Off unless both are
 * set. Read each time, so it can be switched without a restart in tests.
 */
export function reviewAccount(): { email: string; code: string } | null {
  const email = process.env.DS_REVIEW_EMAIL?.trim().toLowerCase();
  const code = process.env.DS_REVIEW_CODE?.trim();
  if (!email || !code || !/^\d{6}$/.test(code)) return null;
  return { email, code };
}
