/**
 * Users & revenue (A2): accounts, their plan, the funnel from a landing store click to a paying
 * subscriber, and Stripe's money movements (recorded from its webhooks in routes/billing.ts).
 */
import type { Db } from '../db';
import { FREE_IMPORTS_PER_MONTH, isPremium, monthKey, saveSubscription } from '../plan';

import { addDays, dayKey, RANGES, type Range } from './landing-stats';

/** Dinner Shelf Premium: $39.99 a year, or $8.99 a month. */
export const YEAR_CENTS = 3999;
export const MONTH_CENTS = 899;
/** What one subscriber brings in a year, by how they're billed (no interval: yearly, an older row). Lifetime: none. */
const yearlyCents = (s: { interval?: string | null }) =>
  s.interval === 'lifetime' ? 0 : s.interval === 'month' ? MONTH_CENTS * 12 : YEAR_CENTS;
/** Stripe's card fee when the net isn't known yet: 2.9% + 30¢. */
export const stripeFee = (cents: number) => Math.round(cents * 0.029 + 30);

export type PlanName = 'free' | 'trial' | 'premium';

type SubRow = {
  status: string;
  trial_end: string | null;
  current_period_end: string | null;
  cancel_at_period_end: number;
  promo: number;
  stripe_subscription_id: string | null;
  interval?: string | null;
};

export function planOf(sub: SubRow | null | undefined, now = new Date()): PlanName {
  if (!sub || !isPremium(sub, now)) return 'free';
  return sub.status === 'trialing' ? 'trial' : 'premium';
}

/** "m***a@gmail.com": enough to recognise, not enough to copy. */
export function maskEmail(email: string | null): string {
  if (!email) return '—';
  const [name, domain] = email.split('@');
  if (!domain) return '***';
  return `${name.charAt(0)}***${name.length > 1 ? name.charAt(name.length - 1) : ''}@${domain}`;
}

export const shortId = (id: string) => `usr_${id.replace(/-/g, '').slice(0, 8)}`;

export type UserRow = {
  id: string;
  email: string | null;
  name: string | null;
  platform: string | null;
  acquisition: string | null;
  created_at: string;
  last_active_at: string | null;
  tester: number;
  recipes: number;
  ai_uses: number;
  plan: PlanName;
  sub: SubRow | null;
};

const USER_SELECT = `
  SELECT u.id, u.email, u.name, u.platform, u.acquisition, u.created_at, u.last_active_at, u.tester,
    (SELECT count(*) FROM sync_records r WHERE r.user_id = u.id AND r.kind = 'recipes' AND r.deleted = 0) AS recipes,
    coalesce((SELECT count FROM import_usage i WHERE i.subject = 'user:' || u.id AND i.month = @month), 0) AS ai_uses,
    s.status, s.trial_end, s.current_period_end, s.cancel_at_period_end, s.promo, s.stripe_subscription_id
  FROM users u LEFT JOIN subscriptions s ON s.user_id = u.id`;

type Raw = Omit<UserRow, 'plan' | 'sub'> & Partial<SubRow>;

function toUser(r: Raw, now: Date): UserRow {
  const sub: SubRow | null = r.status
    ? {
        status: r.status,
        trial_end: r.trial_end ?? null,
        current_period_end: r.current_period_end ?? null,
        cancel_at_period_end: r.cancel_at_period_end ?? 0,
        promo: r.promo ?? 0,
        stripe_subscription_id: r.stripe_subscription_id ?? null,
      }
    : null;
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    platform: r.platform,
    acquisition: r.acquisition,
    created_at: r.created_at,
    last_active_at: r.last_active_at,
    tester: r.tester,
    recipes: r.recipes,
    ai_uses: r.ai_uses,
    plan: planOf(sub, now),
    sub,
  };
}

/** For rows with a user_id: not a tester's. Money whose account is gone still counts. */
const NOT_TESTER = '(user_id IS NULL OR user_id NOT IN (SELECT id FROM users WHERE tester = 1))';

/** Users, newest first: search by email or id, filter by plan. Testers only when asked for. */
export function listUsers(
  db: Db,
  opts: { q?: string; plan?: PlanName | 'all'; testers?: boolean; limit?: number; offset?: number },
  now = new Date(),
): { users: UserRow[]; total: number } {
  const q = opts.q?.trim().toLowerCase().replace(/^usr_/, '');
  const where = [
    ...(q ? [`(lower(u.email) LIKE @like OR replace(u.id, '-', '') LIKE @prefix)`] : []),
    ...(opts.testers ? [] : ['u.tester = 0']),
  ];
  const rows = db
    .prepare(`${USER_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY u.created_at DESC`)
    .all({ month: monthKey(now), like: `%${q ?? ''}%`, prefix: `${q ?? ''}%` }) as Raw[];
  const users = rows
    .map((r) => toUser(r, now))
    .filter((u) => !opts.plan || opts.plan === 'all' || u.plan === opts.plan);
  const offset = opts.offset ?? 0;
  return { users: users.slice(offset, offset + (opts.limit ?? 50)), total: users.length };
}

export function planCounts(db: Db, testers = false, now = new Date()): Record<PlanName | 'all', number> {
  const all = listUsers(db, { testers, limit: 1_000_000 }, now).users;
  return {
    all: all.length,
    free: all.filter((u) => u.plan === 'free').length,
    trial: all.filter((u) => u.plan === 'trial').length,
    premium: all.filter((u) => u.plan === 'premium').length,
  };
}

export function getUser(db: Db, id: string, now = new Date()): UserRow | null {
  const r = db.prepare(`${USER_SELECT} WHERE u.id = @id`).get({ id, month: monthKey(now) }) as Raw | undefined;
  return r ? toUser(r, now) : null;
}

export function setTester(db: Db, id: string, on: boolean): boolean {
  return db.prepare('UPDATE users SET tester = ? WHERE id = ?').run(on ? 1 : 0, id).changes > 0;
}

export type Transaction = {
  id: string;
  user_id: string | null;
  kind: string;
  status: string;
  amount_cents: number;
  net_cents: number | null;
  currency: string;
  description: string | null;
  at: string;
};

/** Money movements, newest first (trial starts aren't money and are left out). Testers' only when asked for, or for one user. */
export function listTransactions(
  db: Db,
  opts: { from?: string; userId?: string; testers?: boolean; limit?: number } = {},
): Transaction[] {
  const where = ["kind != 'trial_start'"];
  if (!opts.testers && !opts.userId) where.push(NOT_TESTER);
  const params: unknown[] = [];
  if (opts.from) {
    where.push('at >= ?');
    params.push(opts.from);
  }
  if (opts.userId) {
    where.push('user_id = ?');
    params.push(opts.userId);
  }
  return db
    .prepare(`SELECT * FROM transactions WHERE ${where.join(' AND ')} ORDER BY at DESC LIMIT ?`)
    .all(...params, opts.limit ?? 50) as Transaction[];
}

export type Funnel = {
  range: Range;
  from: string;
  to: string;
  steps: { name: string; value: number | null; note?: string }[];
  totalUsers: number;
  newUsers: number;
  paidSubscribers: number;
  promoSubscribers: number;
  arrCents: number;
  mrrCents: number;
  /** Of the paid subscribers, those billed by the month. */
  monthlySubscribers: number;
  activeTrials: number;
  trialsEndingSoon: number;
  /** Trials that ended in the period, and how many of them became paid. */
  trialCohort: { ended: number; converted: number };
  weeks: { start: string; paid: number }[];
  /** In dollars only: Apple charges in local currencies, listed apart in `local`. */
  revenue: { local: { currency: string; cents: number }[]; grossCents: number; refunds: number; refundCents: number; feeCents: number; proceedsCents: number };
};

const mondayOf = (d: string) => {
  const date = new Date(`${d}T00:00:00Z`);
  return addDays(d, -((date.getUTCDay() + 6) % 7));
};

/** Everything A2's charts and tiles show, for the last `range` days. */
export function funnelReport(db: Db, range: Range, testers = false, now = new Date()): Funnel {
  const counted = testers ? '1' : NOT_TESTER;
  const people = testers ? '1' : 'tester = 0';
  const today = dayKey(now);
  const from = addDays(today, -(RANGES[range] - 1));
  const fromIso = `${from}T00:00:00.000Z`;
  const nowIso = now.toISOString();
  const one = <T>(sql: string, ...p: unknown[]) => db.prepare(sql).get(...p) as T;

  const storeClicks = one<{ n: number }>(
    `SELECT coalesce(sum(value), 0) AS n FROM landing_daily WHERE metric = 'clicks' AND dim1 IN ('ios', 'android') AND day >= ?`,
    from,
  ).n;
  const newUsers = one<{ n: number }>(`SELECT count(*) AS n FROM users WHERE ${people} AND created_at >= ?`, fromIso).n;
  const trials = one<{ n: number }>(
    `SELECT count(*) AS n FROM transactions WHERE ${counted} AND kind = 'trial_start' AND at >= ?`,
    fromIso,
  ).n;
  const paid = one<{ n: number }>(
    `SELECT count(*) AS n FROM transactions WHERE ${counted} AND kind IN ('trial_converted', 'subscription') AND status = 'paid' AND at >= ?`,
    fromIso,
  ).n;

  const subs = db.prepare(`SELECT * FROM subscriptions WHERE ${counted}`).all() as (SubRow & { user_id: string })[];
  const paying = subs.filter((s) => planOf(s, now) === 'premium');
  const paidSubscribers = paying.filter((s) => !s.promo).length;
  const promoSubscribers = paying.length - paidSubscribers;
  const paidSubs = paying.filter((s) => !s.promo);
  const arrCents = paidSubs.reduce((sum, s) => sum + yearlyCents(s), 0);
  const monthlySubscribers = paidSubs.filter((s) => s.interval === 'month').length;
  const trialing = subs.filter((s) => planOf(s, now) === 'trial');
  const soon = now.getTime() + 48 * 3_600_000;
  const trialsEndingSoon = trialing.filter((s) => s.trial_end && Date.parse(s.trial_end) <= soon).length;

  // Cohort: trials whose end fell in the period, converted if a paid charge followed.
  const ended = subs.filter((s) => s.trial_end && s.trial_end >= fromIso && s.trial_end <= nowIso);
  const converted = ended.filter(
    (s) =>
      s.status === 'active' ||
      !!db
        .prepare(`SELECT 1 FROM transactions WHERE user_id = ? AND kind = 'trial_converted' AND status = 'paid'`)
        .get(s.user_id),
  ).length;

  const weeks: Funnel['weeks'] = [];
  const thisMonday = mondayOf(today);
  for (let i = 11; i >= 0; i--) {
    const start = addDays(thisMonday, -7 * i);
    const n = one<{ n: number }>(
      `SELECT count(*) AS n FROM transactions WHERE ${counted} AND kind IN ('trial_converted', 'subscription') AND status = 'paid'
       AND at >= ? AND at < ?`,
      `${start}T00:00:00.000Z`,
      `${addDays(start, 7)}T00:00:00.000Z`,
    ).n;
    weeks.push({ start, paid: n });
  }

  const all = db
    .prepare(`SELECT kind, status, amount_cents, net_cents, currency FROM transactions WHERE ${counted} AND at >= ? AND kind != 'trial_start'`)
    .all(fromIso) as Pick<Transaction, 'kind' | 'status' | 'amount_cents' | 'net_cents' | 'currency'>[];
  const money = all.filter((m) => m.currency === 'usd');
  const byCurrency = new Map<string, number>();
  for (const m of all)
    if (m.currency !== 'usd' && m.status !== 'failed')
      byCurrency.set(m.currency, (byCurrency.get(m.currency) ?? 0) + m.amount_cents);
  // A refunded Lifetime payment was still charged; its refund is the separate "refund" row.
  const charges = money.filter(
    (m) => m.kind !== 'refund' && (m.status === 'paid' || (m.kind === 'lifetime' && m.status === 'refunded')),
  );
  const grossCents = charges.reduce((s, m) => s + m.amount_cents, 0);
  const feeCents = charges.reduce(
    (s, m) => s + (m.net_cents !== null ? m.amount_cents - m.net_cents : stripeFee(m.amount_cents)),
    0,
  );
  const refundRows = money.filter((m) => m.kind === 'refund');
  const refundCents = -refundRows.reduce((s, m) => s + m.amount_cents, 0);

  return {
    range,
    from,
    to: today,
    steps: [
      { name: 'Store clicks', value: storeClicks },
      { name: 'Installs', value: null, note: 'by store data, not connected yet' },
      { name: 'Sign-ups', value: newUsers },
      { name: 'Trial starts', value: trials },
      { name: 'Paid', value: paid },
    ],
    totalUsers: one<{ n: number }>(`SELECT count(*) AS n FROM users WHERE ${people}`).n,
    newUsers,
    paidSubscribers,
    promoSubscribers,
    arrCents: arrCents,
    mrrCents: Math.round(arrCents / 12),
    monthlySubscribers,
    activeTrials: trialing.length,
    trialsEndingSoon,
    trialCohort: { ended: ended.length, converted },
    weeks,
    revenue: {
      local: [...byCurrency].map(([currency, cents]) => ({ currency, cents })),
      grossCents,
      refunds: refundRows.length,
      refundCents,
      feeCents,
      proceedsCents: grossCents - feeCents - refundCents,
    },
  };
}

/**
 * Premium as a gift for a year: a promo subscription that doesn't renew. Refused when the user
 * already has Premium.
 */
export function grantPremium(db: Db, userId: string, now = new Date()): { ok: true } | { ok: false; error: string } {
  const user = getUser(db, userId, now);
  if (!user) return { ok: false, error: 'No such user' };
  if (user.plan !== 'free') return { ok: false, error: 'This user already has Premium or a trial' };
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
  return { ok: true };
}

export const FREE_LIMIT = FREE_IMPORTS_PER_MONTH;
