import { createHash } from 'node:crypto';

/**
 * Google Analytics 4 Measurement Protocol: a purchase from the server. GA4 counts a purchase once per
 * transaction_id, so this and the browser's purchase (same event id) are one purchase.
 */
export type Ga4Purchase = {
  eventId: string;
  /** Unix seconds. */
  eventTime: number;
  valueCents: number;
  currency: string;
  plan?: string;
  arm?: string;
  /** utm_content of the ad the buyer came from. */
  ad?: string;
  clientId?: string;
  sessionId?: string;
};

export type Ga4Send = (p: Ga4Purchase) => Promise<void>;

/** The same names the /start pages use for their items. */
export const GA4_ITEM_NAMES: Record<string, string> = {
  lifetime: 'Premium Lifetime',
  year: 'Premium first year',
  month: 'Premium first month',
};

/** A client id in GA's own shape, the same for every send of one purchase. */
export function fallbackClientId(eventId: string) {
  const h = createHash('sha256').update(eventId).digest('hex');
  return `${parseInt(h.slice(0, 8), 16)}.${parseInt(h.slice(8, 16), 16)}`;
}

export function ga4Payload(p: Ga4Purchase) {
  const value = p.valueCents / 100;
  return {
    client_id: p.clientId || fallbackClientId(p.eventId),
    timestamp_micros: p.eventTime * 1_000_000,
    non_personalized_ads: true,
    consent: { ad_user_data: 'DENIED', ad_personalization: 'DENIED' },
    events: [
      {
        name: 'purchase',
        params: {
          transaction_id: p.eventId,
          value,
          currency: p.currency.toUpperCase(),
          items: p.plan ? [{ item_id: p.plan, item_name: GA4_ITEM_NAMES[p.plan] ?? p.plan, price: value, quantity: 1 }] : [],
          ...(p.arm ? { arm: p.arm } : {}),
          ...(p.ad ? { ad: p.ad } : {}),
          ...(p.sessionId ? { session_id: p.sessionId } : {}),
          engagement_time_msec: 1,
        },
      },
    ],
  };
}

/** Null unless both the measurement id and the API secret are set. Never throws: failures go to the log. */
export function ga4Mp({
  measurementId,
  apiSecret,
  fetch: f = fetch,
}: {
  measurementId: string | null | undefined;
  apiSecret: string | null | undefined;
  fetch?: typeof fetch;
}): Ga4Send | null {
  if (!measurementId || !apiSecret) return null;
  const url = `https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(measurementId)}&api_secret=${encodeURIComponent(apiSecret)}`;
  return async (p) => {
    try {
      const res = await f(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(ga4Payload(p)),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) console.error('ga4 purchase failed', res.status);
    } catch (err) {
      console.error('ga4 purchase failed', err instanceof Error ? err.message : 'unknown error');
    }
  };
}
