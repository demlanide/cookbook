import { Environment, SignedDataVerifier, VerificationException, VerificationStatus } from '@apple/app-store-server-library';

import { nowIso, type Db } from './db';
import { isPremium, paidKind } from './plan';

/**
 * Premium bought through Apple, everywhere but the US App Store (there it's Stripe). The app sends
 * the signed transaction right after the purchase; Apple's server notifications keep it current:
 * renewals, cancellations, failed payments, refunds.
 */

/** The products in App Store Connect, one subscription group. */
export const APPLE_PRODUCTS: Record<string, 'year' | 'month'> = {
  'com.dinnershelf.premium.year': 'year',
  'com.dinnershelf.premium.month': 'month',
};

/** The fields used of Apple's signed transaction. */
export type AppleTransaction = {
  transactionId?: string;
  originalTransactionId?: string;
  productId?: string;
  /** The Dinner Shelf account id the app put on the purchase. */
  appAccountToken?: string;
  purchaseDate?: number;
  expiresDate?: number;
  revocationDate?: number;
  signedDate?: number;
  isUpgraded?: boolean;
  offerType?: number;
  offerDiscountType?: string;
  /** In thousandths of the currency's main unit. */
  price?: number;
  currency?: string;
  environment?: string;
};

export type AppleRenewal = {
  autoRenewStatus?: number;
  isInBillingRetryPeriod?: boolean;
  gracePeriodExpiresDate?: number;
  signedDate?: number;
};

export type AppleNotification = {
  type: string;
  transaction: AppleTransaction | null;
  renewal: AppleRenewal | null;
};

/** Checks Apple's signature and hands back what was signed; throws AppleSignatureError otherwise. */
export type AppleVerifier = {
  transaction: (jws: string) => Promise<AppleTransaction>;
  notification: (payload: string) => Promise<AppleNotification>;
};

export class AppleSignatureError extends Error {
  constructor(
    /** Apple's certificate check couldn't be reached: worth trying again. */
    readonly retry: boolean,
  ) {
    super(retry ? 'Apple’s signature can’t be checked right now' : 'Not signed by Apple for this app');
  }
}

/** Apple Root CA - G3 (SHA-256 63:34:3A:BF…91:79), which signs everything the App Store sends. */
const APPLE_ROOT_G3 = `-----BEGIN CERTIFICATE-----
MIICQzCCAcmgAwIBAgIILcX8iNLFS5UwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwS
QXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQLDB1BcHBsZSBDZXJ0aWZpY2F0aW9u
IEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcN
MTQwNDMwMTgxOTA2WhcNMzkwNDMwMTgxOTA2WjBnMRswGQYDVQQDDBJBcHBsZSBS
b290IENBIC0gRzMxJjAkBgNVBAsMHUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9y
aXR5MRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQGEwJVUzB2MBAGByqGSM49
AgEGBSuBBAAiA2IABJjpLz1AcqTtkyJygRMc3RCV8cWjTnHcFBbZDuWmBSp3ZHtf
TjjTuxxEtX/1H7YyYl3J6YRbTzBPEVoA/VhYDKX1DyxNB0cTddqXl5dvMVztK517
IDvYuVTZXpmkOlEKMaNCMEAwHQYDVR0OBBYEFLuw3qFYM4iapIqZ3r6966/ayySr
MA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMAoGCCqGSM49BAMDA2gA
MGUCMQCD6cHEFl4aXTQY2e3v9GwOAEZLuN+yRhHFD/3meoyhpmvOwgPUnPWTxnS4
at+qIxUCMG1mihDK1A3UT82NQz60imOlM27jbdoXt2QfyFMm+YhidDkLF1vLUagM
6BgD56KyKA==
-----END CERTIFICATE-----`;

export function appleVerifier({ bundleId, appId }: { bundleId: string; appId: number }): AppleVerifier {
  const roots = [Buffer.from(APPLE_ROOT_G3.replace(/-----[^-]+-----|\s/g, ''), 'base64')];
  // TestFlight and App Review buy in Apple's sandbox, on this same server.
  const environments = [Environment.PRODUCTION, Environment.SANDBOX].map(
    (env) => new SignedDataVerifier(roots, true, env, bundleId, appId),
  );
  const check = async <T>(read: (v: SignedDataVerifier) => Promise<T>): Promise<T> => {
    let retry = false;
    for (const v of environments) {
      try {
        return await read(v);
      } catch (err) {
        if (err instanceof VerificationException && err.status === VerificationStatus.RETRYABLE_VERIFICATION_FAILURE)
          retry = true;
      }
    }
    throw new AppleSignatureError(retry);
  };
  return {
    transaction: (jws) => check((v) => v.verifyAndDecodeTransaction(jws)),
    notification: (payload) =>
      check(async (v) => {
        const n = await v.verifyAndDecodeNotification(payload);
        const tx = n.data?.signedTransactionInfo;
        const renewal = n.data?.signedRenewalInfo;
        return {
          type: String(n.notificationType ?? ''),
          transaction: tx ? await v.verifyAndDecodeTransaction(tx) : null,
          renewal: renewal ? await v.verifyAndDecodeRenewalInfo(renewal) : null,
        };
      }),
  };
}

type Row = {
  user_id: string;
  status: string;
  trial_end: string | null;
  current_period_end: string | null;
  cancel_at_period_end: number;
  interval: string | null;
  promo: number;
  provider: string | null;
  apple_original_id: string | null;
  apple_signed_at: number | null;
};

const iso = (ms: number) => new Date(ms).toISOString();

/** Whose purchase this is: the account it was made for, else the one that has it already. */
export function appleOwner(db: Db, tx: AppleTransaction): string | null {
  const token = tx.appAccountToken?.toLowerCase();
  if (token && db.prepare('SELECT 1 FROM users WHERE id = ?').get(token)) return token;
  const row = db.prepare('SELECT user_id FROM subscriptions WHERE apple_original_id = ?').get(tx.originalTransactionId) as
    { user_id: string } | undefined;
  return row?.user_id ?? null;
}

/**
 * Keeps an account's Premium in step with one Apple transaction. 'taken' when the subscription
 * belongs to another account; 'ignored' for news that changes nothing (a stranger's product, an
 * older message arriving late, an account that already has Premium another way).
 */
export function applyApple(
  db: Db,
  userId: string,
  tx: AppleTransaction,
  renewal: AppleRenewal | null = null,
  now = new Date(),
): 'applied' | 'ignored' | 'taken' {
  const interval = APPLE_PRODUCTS[tx.productId ?? ''];
  const original = tx.originalTransactionId;
  // An upgraded transaction was replaced by the one for the new plan, which comes on its own.
  if (!interval || !original || !tx.expiresDate || (tx.isUpgraded && !tx.revocationDate)) return 'ignored';

  return db.transaction(() => {
    const holder = db.prepare('SELECT * FROM subscriptions WHERE apple_original_id = ?').get(original) as Row | undefined;
    if (holder && holder.user_id !== userId) {
      // Moves only when it was bought again for this account; restoring someone else's doesn't take it.
      if (tx.appAccountToken?.toLowerCase() !== userId) return 'taken' as const;
      db.prepare('UPDATE subscriptions SET apple_original_id = NULL, apple_signed_at = NULL WHERE user_id = ?').run(
        holder.user_id,
      );
      if (holder.provider === 'apple')
        db.prepare(`UPDATE subscriptions SET status = 'canceled' WHERE user_id = ?`).run(holder.user_id);
    }
    const row = db.prepare('SELECT * FROM subscriptions WHERE user_id = ?').get(userId) as Row | undefined;
    const signed = Math.max(tx.signedDate ?? 0, renewal?.signedDate ?? 0);
    if (row?.apple_original_id === original && signed < (row.apple_signed_at ?? 0)) return 'ignored' as const;

    const revoked = !!tx.revocationDate;
    const grace = renewal?.gracePeriodExpiresDate ?? 0;
    const until = revoked ? tx.revocationDate! : Math.max(tx.expiresDate!, grace);
    const live = !revoked && until > now.getTime();
    const trial = tx.offerType === 1 && tx.offerDiscountType === 'FREE_TRIAL';
    const status = live
      ? trial && tx.expiresDate! > now.getTime()
        ? 'trialing'
        : 'active'
      : !revoked && renewal?.isInBillingRetryPeriod
        ? 'past_due'
        : 'canceled';

    // Lifetime, a running Stripe subscription or a gift stays; Apple's takes over once it has ended.
    const other = row && row.provider !== 'apple' && isPremium(row, now);
    if (other && !(row.promo === 1 && live)) return 'ignored' as const;
    // An old subscription's end isn't news for someone with a newer one.
    if (!live && row?.apple_original_id && row.apple_original_id !== original) return 'ignored' as const;

    const ends = renewal?.autoRenewStatus !== undefined ? renewal.autoRenewStatus === 0 : null;
    const keptEnds = row?.apple_original_id === original ? row.cancel_at_period_end : 0;
    db.prepare(
      `INSERT INTO subscriptions (user_id, status, trial_end, current_period_end, cancel_at_period_end, interval,
         promo, provider, apple_original_id, apple_signed_at, updated_at)
       VALUES (@user, @status, @trialEnd, @until, @ends, @interval, 0, 'apple', @original, @signed, @at)
       ON CONFLICT (user_id) DO UPDATE SET status = excluded.status,
         trial_end = coalesce(excluded.trial_end, trial_end), current_period_end = excluded.current_period_end,
         cancel_at_period_end = excluded.cancel_at_period_end, interval = excluded.interval, promo = 0,
         provider = 'apple', apple_original_id = excluded.apple_original_id,
         apple_signed_at = excluded.apple_signed_at, updated_at = excluded.updated_at`,
    ).run({
      user: userId,
      status,
      trialEnd: trial ? iso(tx.expiresDate!) : null,
      until: iso(until),
      ends: ends === null ? keptEnds : ends ? 1 : 0,
      interval,
      original,
      signed,
      at: nowIso(),
    });
    return 'applied' as const;
  })();
}

/** The money for the admin's payments: charges, refunds and trial starts. Sandbox purchases aren't money. */
export function recordApple(db: Db, userId: string, tx: AppleTransaction, type = '') {
  if (tx.environment !== 'Production' || !tx.transactionId || !APPLE_PRODUCTS[tx.productId ?? '']) return;
  const add = db.prepare(
    `INSERT OR IGNORE INTO transactions (id, user_id, kind, status, amount_cents, net_cents, currency, description, at)
     VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
  );
  // Hundredths, like every amount here, whatever the currency.
  const amount = Math.round((tx.price ?? 0) / 10);
  const currency = (tx.currency ?? 'usd').toLowerCase();
  const at = iso(tx.purchaseDate ?? Date.now());
  const id = `apple_${tx.transactionId}`;
  if (tx.offerType === 1 && tx.offerDiscountType === 'FREE_TRIAL')
    add.run(`trial_apple_${tx.originalTransactionId}`, userId, 'trial_start', 'trialing', 0, currency, 'Free trial started', at);
  if (amount > 0) add.run(id, userId, paidKind(db, userId, id), 'paid', amount, currency, 'App Store', at);
  if (type === 'REFUND' && amount > 0)
    add.run(`re_${id}`, userId, 'refund', 'refunded', -amount, currency, 'App Store refund', iso(tx.revocationDate ?? Date.now()));
}
