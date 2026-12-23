import { nowIso, type Db } from './db';

/** Free plan: this many recipe imports (link, screenshots, cookbook photo) a month. Typing a recipe in never counts. */
/**
 * Everything that uses AI is Premium; the free plan gets this many AI uses a month, shared by imports
 * (links, screenshots, cookbook photos), food logged from a photo or text, calorie estimates for typed
 * recipes and ingredient swaps. Typing things in yourself never counts. (Names say "import" for history.)
 */
export const FREE_IMPORTS_PER_MONTH = 10;

export type Plan = {
  premium: boolean;
  /** Stripe status: trialing, active, past_due, canceled… Null on the free plan. */
  status: string | null;
  trialEnd: string | null;
  renewsAt: string | null;
  cancelAtPeriodEnd: boolean;
  /** Billed by the year or by the month; null on the free plan or a gift. */
  interval: 'year' | 'month' | null;
  /** Who bills it, and so where it's managed and cancelled; null on the free plan or a gift. */
  provider: 'stripe' | 'apple' | null;
  importsUsed: number;
  importLimit: number | null;
  /** When the free imports come back: the first of next month, UTC. */
  resetsAt: string;
};

/** "2026-11" in UTC. */
export const monthKey = (now = new Date()) => now.toISOString().slice(0, 7);

export function nextMonthStart(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
}

type SubRow = {
  status: string;
  trial_end: string | null;
  current_period_end: string | null;
  cancel_at_period_end: number;
  interval?: string | null;
  provider?: string | null;
  stripe_subscription_id?: string | null;
};

export function isPremium(sub: SubRow | undefined, now = new Date()): boolean {
  if (!sub) return false;
  if (sub.status !== 'active' && sub.status !== 'trialing') return false;
  const until = sub.status === 'trialing' ? (sub.trial_end ?? sub.current_period_end) : sub.current_period_end;
  // A day of grace for webhooks that arrive late after a renewal.
  return !until || Date.parse(until) + 86_400_000 > now.getTime();
}

export function getPlan(db: Db, subject: string, userId: string | null, now = new Date()): Plan {
  const sub = userId
    ? (db.prepare('SELECT * FROM subscriptions WHERE user_id = ?').get(userId) as SubRow | undefined)
    : undefined;
  const premium = isPremium(sub, now);
  const used = db
    .prepare('SELECT count FROM import_usage WHERE subject = ? AND month = ?')
    .get(subject, monthKey(now)) as { count: number } | undefined;
  return {
    premium,
    status: sub?.status ?? null,
    trialEnd: sub?.trial_end ?? null,
    renewsAt: sub?.current_period_end ?? null,
    cancelAtPeriodEnd: sub?.cancel_at_period_end === 1,
    interval: sub?.interval === 'month' || sub?.interval === 'year' ? sub.interval : null,
    provider: sub?.provider === 'apple' ? 'apple' : sub?.stripe_subscription_id ? 'stripe' : null,
    importsUsed: used?.count ?? 0,
    importLimit: premium ? null : FREE_IMPORTS_PER_MONTH,
    resetsAt: nextMonthStart(now),
  };
}

export function canImport(plan: Plan): boolean {
  return plan.importLimit === null || plan.importsUsed < plan.importLimit;
}

export function countImport(db: Db, subject: string, now = new Date()) {
  db.prepare(
    `INSERT INTO import_usage (subject, month, count) VALUES (?, ?, 1)
     ON CONFLICT (subject, month) DO UPDATE SET count = count + 1`,
  ).run(subject, monthKey(now));
}

/** Signed in: the account (so the limit follows the person). Signed out: the device. */
export function usageSubject(userId: string | null, deviceId: string | undefined, ip: string): string {
  if (userId) return `user:${userId}`;
  if (deviceId && /^[A-Za-z0-9-]{16,64}$/.test(deviceId)) return `device:${deviceId}`;
  return `ip:${ip}`;
}

/** First sign-in on a device: free imports already used there carry over to the account. */
export function mergeDeviceUsage(db: Db, deviceId: string | undefined, userId: string, now = new Date()) {
  if (!deviceId || !/^[A-Za-z0-9-]{16,64}$/.test(deviceId)) return;
  const month = monthKey(now);
  const device = db
    .prepare('SELECT count FROM import_usage WHERE subject = ? AND month = ?')
    .get(`device:${deviceId}`, month) as { count: number } | undefined;
  if (!device) return;
  db.prepare(
    `INSERT INTO import_usage (subject, month, count) VALUES (?, ?, ?)
     ON CONFLICT (subject, month) DO UPDATE SET count = max(count, excluded.count)`,
  ).run(`user:${userId}`, month, device.count);
}

/** What a payment is for the funnel: the first one, the first after a trial, or a renewal. */
export function paidKind(db: Db, userId: string | null, id: string): 'renewal' | 'trial_converted' | 'subscription' {
  const earlier = userId
    ? (db
        .prepare(
          `SELECT kind FROM transactions WHERE user_id = ? AND id != ? AND (status = 'paid' OR kind = 'trial_start')`,
        )
        .all(userId, id) as { kind: string }[])
    : [];
  const paidBefore = earlier.some((t) => t.kind !== 'trial_start');
  const hadTrial = earlier.some((t) => t.kind === 'trial_start');
  return paidBefore ? 'renewal' : hadTrial ? 'trial_converted' : 'subscription';
}

export function saveSubscription(
  db: Db,
  userId: string,
  s: {
    customerId: string | null;
    subscriptionId: string | null;
    status: string;
    trialEnd: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    interval?: string | null;
  },
) {
  db.prepare(
    `INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status, trial_end, current_period_end,
       cancel_at_period_end, interval, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET
       stripe_customer_id = coalesce(excluded.stripe_customer_id, stripe_customer_id),
       stripe_subscription_id = coalesce(excluded.stripe_subscription_id, stripe_subscription_id),
       status = excluded.status, trial_end = excluded.trial_end, current_period_end = excluded.current_period_end,
       cancel_at_period_end = excluded.cancel_at_period_end,
       interval = coalesce(excluded.interval, interval), provider = NULL, updated_at = excluded.updated_at`,
  ).run(
    userId,
    s.customerId,
    s.subscriptionId,
    s.status,
    s.trialEnd,
    s.currentPeriodEnd,
    s.cancelAtPeriodEnd ? 1 : 0,
    s.interval ?? null,
    nowIso(),
  );
}

/**
 * Premium as a year's gift (a promo subscription that doesn't renew), unless the account already
 * has Premium. Used for the App Review demo account on each sign-in.
 */
export function ensureGiftPremium(db: Db, userId: string, now = new Date()) {
  const sub = db.prepare('SELECT * FROM subscriptions WHERE user_id = ?').get(userId) as SubRow | undefined;
  if (isPremium(sub, now)) return;
  const until = new Date(now);
  until.setUTCFullYear(until.getUTCFullYear() + 1);
  saveSubscription(db, userId, {
    customerId: null,
    subscriptionId: null,
    status: 'active',
    trialEnd: null,
    currentPeriodEnd: until.toISOString(),
    cancelAtPeriodEnd: true,
  });
  db.prepare('UPDATE subscriptions SET promo = 1 WHERE user_id = ?').run(userId);
}
