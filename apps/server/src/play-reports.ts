import { randomUUID } from 'node:crypto';

import { importPKCS8, SignJWT } from 'jose';
import type Stripe from 'stripe';

import { nowIso, type Db } from './db';

/**
 * Google Play's external content links program (US): Android sends people to Stripe for Premium,
 * and every payment that follows (the $0 trial included), renewal and refund is reported to Google
 * through the externaltransactions API, which bills the program's service fee.
 *
 * Reports are queued in play_reports and sent in order; one that fails is retried later, and a
 * refund waits until the payment it refunds has been accepted.
 */

/** Sends one request to the Google Play Developer API. Tests stand in for it. */
export type PlaySend = (path: string, body: unknown) => Promise<{ status: number; text: string }>;

const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/';

/** A sender authenticated as the service account, or null when none is configured. */
export function playSender(serviceAccount: string | null, fetchImpl: typeof fetch = fetch): PlaySend | null {
  if (!serviceAccount) return null;
  const raw = serviceAccount.trim().startsWith('{')
    ? serviceAccount
    : Buffer.from(serviceAccount, 'base64').toString('utf8');
  const key = JSON.parse(raw) as { client_email: string; private_key: string };
  let cached: { token: string; until: number } | null = null;

  const accessToken = async () => {
    if (cached && cached.until > Date.now() + 60_000) return cached.token;
    const now = Math.floor(Date.now() / 1000);
    const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/androidpublisher' })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(key.client_email)
      .setAudience('https://oauth2.googleapis.com/token')
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(await importPKCS8(key.private_key, 'RS256'));
    const res = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    });
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) throw new Error(`Google token: HTTP ${res.status}`);
    cached = { token: json.access_token, until: Date.now() + (json.expires_in ?? 3600) * 1000 };
    return cached.token;
  };

  return async (path, body) => {
    const res = await fetchImpl(API + path, {
      method: 'POST',
      headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, text: await res.text() };
  };
}

/** Keeps the token Play issued before linking out; the returned ref goes on the subscription. */
export function rememberPlayToken(db: Db, userId: string, token: string) {
  const ref = randomUUID();
  db.prepare('INSERT INTO play_link_tokens (ref, user_id, token, created_at) VALUES (?, ?, ?, ?)').run(
    ref,
    userId,
    token,
    nowIso(),
  );
  return ref;
}

const money = (cents: number) => ({ priceMicros: String(cents * 10_000), currency: 'USD' });
const iso = (unix: number | null | undefined) => new Date((unix ?? Date.now() / 1000) * 1000).toISOString();

/**
 * A paid invoice on a subscription that began with a Play link-out: the first one (the trial's $0,
 * or the first charge) is the initial transaction and carries Play's token; later ones are
 * renewals of it. Anything else (web or iPhone purchases) isn't Google's business and is skipped.
 */
export function queuePlayInvoice(db: Db, invoice: Stripe.Invoice, packageName: string) {
  const details = invoice.parent?.subscription_details;
  const ref = details?.metadata?.playRef;
  if (!ref || !invoice.id || !details) return false;
  const subscriptionId = typeof details.subscription === 'string' ? details.subscription : details.subscription.id;
  const tax = (invoice.total_taxes ?? []).reduce((sum, t) => sum + t.amount, 0);
  const preTax = Math.max(0, invoice.amount_paid - tax);
  const time = iso(invoice.status_transitions?.paid_at ?? invoice.created);
  const base = {
    originalPreTaxAmount: money(preTax),
    originalTaxAmount: money(tax),
    transactionTime: time,
    userTaxAddress: { regionCode: 'US' },
  };
  const initial = !db.prepare(`SELECT 1 FROM play_reports WHERE external_id = ?`).get(subscriptionId);
  let externalId: string;
  let body: object;
  if (initial) {
    const token = (db.prepare('SELECT token FROM play_link_tokens WHERE ref = ?').get(ref) as { token: string } | undefined)
      ?.token;
    if (!token) return false;
    externalId = subscriptionId;
    body = {
      ...base,
      recurringTransaction: { externalTransactionToken: token, externalSubscription: { subscriptionType: 'RECURRING' } },
      externalOfferDetails: { linkType: 'LINK_TO_DIGITAL_CONTENT_OFFER' },
    };
  } else {
    externalId = invoice.id;
    body = {
      ...base,
      recurringTransaction: {
        initialExternalTransactionId: subscriptionId,
        externalSubscription: { subscriptionType: 'RECURRING' },
      },
    };
  }
  const path = `applications/${packageName}/externalTransactions?externalTransactionId=${encodeURIComponent(externalId)}`;
  const added = db
    .prepare(
      `INSERT OR IGNORE INTO play_reports (external_id, kind, subscription_id, invoice_id, amount_cents, path, body, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    )
    .run(externalId, initial ? 'initial' : 'renewal', subscriptionId, invoice.id, preTax, path, JSON.stringify(body), nowIso());
  return added.changes > 0;
}

/**
 * A refund on an invoice that was reported to Google. `refundedTotal` is the charge's refunded
 * amount so far; only the part not yet reported is sent, as a full or partial refund.
 */
export function queuePlayRefund(db: Db, invoiceId: string, refundedTotal: number, at: number, packageName: string) {
  const paid = db
    .prepare(`SELECT external_id, subscription_id, amount_cents, refunded_cents FROM play_reports
              WHERE invoice_id = ? AND kind != 'refund'`)
    .get(invoiceId) as
    | { external_id: string; subscription_id: string; amount_cents: number; refunded_cents: number }
    | undefined;
  if (!paid || paid.amount_cents === 0) return false;
  const cents = Math.min(refundedTotal, paid.amount_cents) - paid.refunded_cents;
  if (cents <= 0) return false;
  const refundId = `${paid.external_id}.refund.${paid.refunded_cents + cents}`;
  const full = paid.refunded_cents === 0 && cents >= paid.amount_cents;
  const body = full
    ? { refundTime: iso(at), fullRefund: {} }
    : { refundTime: iso(at), partialRefund: { refundId, refundPreTaxAmount: money(cents) } };
  db.transaction(() => {
    db.prepare(
      `INSERT OR IGNORE INTO play_reports (external_id, kind, subscription_id, invoice_id, amount_cents, path, body, status, created_at)
       VALUES (?, 'refund', ?, ?, ?, ?, ?, 'pending', ?)`,
    ).run(
      refundId,
      paid.subscription_id,
      invoiceId,
      -cents,
      `applications/${packageName}/externalTransactions/${encodeURIComponent(paid.external_id)}:refund`,
      JSON.stringify(body),
      nowIso(),
    );
    db.prepare('UPDATE play_reports SET refunded_cents = refunded_cents + ? WHERE external_id = ?').run(
      cents,
      paid.external_id,
    );
  })();
  return true;
}

const flushing = new WeakMap<Db, Promise<number>>();

/** Sends what's waiting, oldest first. Returns how many Google accepted. One run at a time. */
export function flushPlayReports(db: Db, send: PlaySend | null): Promise<number> {
  if (!send) return Promise.resolve(0);
  const running = flushing.get(db);
  if (running) return running;
  const run = (async () => {
    let sent = 0;
    try {
      const rows = db
        .prepare(`SELECT external_id, kind, subscription_id, invoice_id, path, body FROM play_reports
                  WHERE status = 'pending' ORDER BY created_at, rowid`)
        .all() as { external_id: string; kind: string; subscription_id: string; invoice_id: string | null; path: string; body: string }[];
      for (const row of rows) {
        // Renewals and refunds only make sense once the payment they follow is with Google.
        if (row.kind !== 'initial') {
          const parent = db
            .prepare(
              row.kind === 'refund'
                ? `SELECT status FROM play_reports WHERE invoice_id = ? AND kind != 'refund'`
                : `SELECT status FROM play_reports WHERE external_id = ?`,
            )
            .get(row.kind === 'refund' ? row.invoice_id : row.subscription_id) as { status: string } | undefined;
          if (parent?.status !== 'reported') continue;
        }
        let outcome: { status: number; text: string };
        try {
          outcome = await send(row.path, JSON.parse(row.body));
        } catch (err) {
          outcome = { status: 0, text: (err as Error).message };
        }
        // 409: Google already has it (a retry after a lost answer).
        if ((outcome.status >= 200 && outcome.status < 300) || outcome.status === 409) {
          db.prepare(`UPDATE play_reports SET status = 'reported', reported_at = ?, last_error = NULL, attempts = attempts + 1
                      WHERE external_id = ?`).run(nowIso(), row.external_id);
          sent++;
        } else {
          db.prepare('UPDATE play_reports SET attempts = attempts + 1, last_error = ? WHERE external_id = ?').run(
            `HTTP ${outcome.status}: ${outcome.text.slice(0, 500)}`,
            row.external_id,
          );
        }
      }
    } finally {
      flushing.delete(db);
    }
    return sent;
  })();
  flushing.set(db, run);
  return run;
}
