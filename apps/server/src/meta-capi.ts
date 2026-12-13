import { createHash } from 'node:crypto';

/**
 * Meta Conversions API: a Purchase from the server, deduplicated against the browser pixel's
 * Purchase by the shared event_id.
 */
export type CapiPurchase = {
  eventId: string;
  /** Unix seconds. */
  eventTime: number;
  sourceUrl: string;
  email: string;
  valueCents: number;
  currency: string;
  fbp?: string;
  fbc?: string;
  plan?: string;
};

export type CapiSend = (p: CapiPurchase) => Promise<void>;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export function capiEvent(p: CapiPurchase) {
  return {
    event_name: 'Purchase',
    event_time: p.eventTime,
    event_id: p.eventId,
    action_source: 'website',
    event_source_url: p.sourceUrl,
    user_data: {
      em: [sha256(p.email.trim().toLowerCase())],
      ...(p.fbp ? { fbp: p.fbp } : {}),
      ...(p.fbc ? { fbc: p.fbc } : {}),
    },
    custom_data: {
      value: p.valueCents / 100,
      currency: p.currency.toUpperCase(),
      ...(p.plan ? { content_name: p.plan } : {}),
    },
  };
}

/** Null unless both the pixel and the token are set. Never throws: failures go to the log. */
export function metaCapi({
  pixelId,
  token,
  fetch: f = fetch,
}: {
  pixelId: string | null | undefined;
  token: string | null | undefined;
  fetch?: typeof fetch;
}): CapiSend | null {
  if (!pixelId || !token) return null;
  return async (p) => {
    try {
      const res = await f(`https://graph.facebook.com/v21.0/${encodeURIComponent(pixelId)}/events`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // The token goes in the body, not the URL, so it stays out of request logs.
        body: JSON.stringify({ data: [capiEvent(p)], access_token: token }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: { message?: string; code?: number } } | null;
        console.error('meta capi purchase failed', res.status, err?.error?.code ?? '', err?.error?.message ?? '');
      }
    } catch (err) {
      console.error('meta capi purchase failed', err instanceof Error ? err.message : 'unknown error');
    }
  };
}
