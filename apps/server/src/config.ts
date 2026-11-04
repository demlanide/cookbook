import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Server settings from the environment. ANTHROPIC_API_KEY is read by the SDK itself. */
export const config = {
  port: Number(process.env.PORT ?? 8787),
  /** Cheapest current Claude model; recipe extraction is a simple, well-specified task. */
  extractModel: process.env.LADLE_EXTRACT_MODEL ?? 'claude-haiku-5-5',
  whisperModel: process.env.LADLE_WHISPER_MODEL ?? path.join(root, 'models', 'ggml-base.bin'),
  /** Longer videos are rarely single recipes and cost more to read. */
  maxVideoSeconds: Number(process.env.LADLE_MAX_VIDEO_SECONDS ?? 600),
  /** SQLite file with accounts, Discover and synced libraries. */
  dbPath: process.env.LADLE_DB ?? path.join(root, 'data', 'ladle.db'),
  /** Where synced recipe photos are kept. */
  dataDir: process.env.LADLE_DATA_DIR ?? path.join(root, 'data'),
  /** Sign in with Apple tokens must be issued for this app. */
  appleBundleId: process.env.LADLE_APPLE_BUNDLE_ID ?? 'com.dinnershelf.app',
  /** Unlocks the /admin routes (claims, Edits). Unset: admin is off. */
  adminToken: process.env.LADLE_ADMIN_TOKEN ?? null,
  /** Public address of this server, e.g. https://api.dinnershelf.com; Stripe sends people back here. */
  publicUrl: process.env.LADLE_PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 8787}`,
  stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? null,
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? null,
  /** Price of Dinner Shelf Premium ($39.99 a year) in the Stripe dashboard. */
  stripePriceId: process.env.STRIPE_PRICE_ID ?? null,
};
