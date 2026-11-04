import { describe, expect, it } from 'vitest';

import { openDb } from './db';
import { countImport, getPlan, isPremium, mergeDeviceUsage, nextMonthStart, saveSubscription } from './plan';

describe('plan', () => {
  it('resets on the first of the next month', () => {
    expect(nextMonthStart(new Date('2026-11-04T10:00:00Z'))).toBe('2026-12-01T00:00:00.000Z');
    expect(nextMonthStart(new Date('2026-12-31T23:00:00Z'))).toBe('2027-01-01T00:00:00.000Z');
  });

  it('treats trialing and active subscriptions as Premium until they lapse', () => {
    const now = new Date('2026-11-04T00:00:00Z');
    const sub = (status: string, end: string) => ({
      status,
      trial_end: end,
      current_period_end: end,
      cancel_at_period_end: 0,
    });
    expect(isPremium(sub('trialing', '2026-11-10T00:00:00Z'), now)).toBe(true);
    expect(isPremium(sub('active', '2026-11-10T00:00:00Z'), now)).toBe(true);
    expect(isPremium(sub('active', '2026-11-01T00:00:00Z'), now)).toBe(false);
    expect(isPremium(sub('canceled', '2026-12-10T00:00:00Z'), now)).toBe(false);
    expect(isPremium(sub('past_due', '2026-12-10T00:00:00Z'), now)).toBe(false);
  });

  it('carries a device’s used imports over to the account on sign-in, without resetting them', () => {
    const db = openDb(':memory:');
    db.prepare(`INSERT INTO users (id, email, created_at) VALUES ('u1', 'a@b.co', 'x')`).run();
    for (let i = 0; i < 7; i++) countImport(db, 'device:dddddddddddddddd');
    mergeDeviceUsage(db, 'dddddddddddddddd', 'u1');
    expect(getPlan(db, 'user:u1', 'u1').importsUsed).toBe(7);

    saveSubscription(db, 'u1', {
      customerId: 'cus_1',
      subscriptionId: 'sub_1',
      status: 'trialing',
      trialEnd: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
    });
    expect(getPlan(db, 'user:u1', 'u1')).toMatchObject({ premium: true, importLimit: null });
  });
});
