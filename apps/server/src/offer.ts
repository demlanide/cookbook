import type { Db } from './db';

/**
 * The founding offer: Year at half price for the first year and Lifetime, both until it ends, plus
 * the landing's monthly offer. Ads link to /go/start, which sends each visitor to one of three
 * pages (/start/<arm>/) so the offers can be compared.
 */
export const ARMS = ['year', 'lifetime', 'founding'] as const;
export type Arm = (typeof ARMS)[number];
export const OFFER_PLANS = ['year', 'lifetime', 'month'] as const;
export type OfferPlan = (typeof OFFER_PLANS)[number];

export type OfferConfig = { offerEndsAt?: string; lifetimeSeats?: number };

const DEFAULT_END = '2027-01-05T07:59:00Z';
const DEFAULT_SEATS = 500;

export function offerEndsAt(cfg: OfferConfig): Date {
  const t = Date.parse(cfg.offerEndsAt ?? '');
  return new Date(Number.isFinite(t) ? t : Date.parse(DEFAULT_END));
}

export const offerOpen = (cfg: OfferConfig, now = new Date()) => now.getTime() < offerEndsAt(cfg).getTime();

export const lifetimeSeats = (cfg: OfferConfig) =>
  Number.isInteger(cfg.lifetimeSeats) && cfg.lifetimeSeats! >= 0 ? cfg.lifetimeSeats! : DEFAULT_SEATS;

/** Lifetime seats taken: paid Lifetime purchases that weren't refunded. */
export function lifetimeSold(db: Db): number {
  return (
    db.prepare(`SELECT count(*) AS n FROM transactions WHERE kind = 'lifetime' AND status = 'paid'`).get() as {
      n: number;
    }
  ).n;
}

export function offerStatus(db: Db, cfg: OfferConfig, now = new Date()) {
  const seats = lifetimeSeats(cfg);
  return {
    open: offerOpen(cfg, now),
    endsAt: offerEndsAt(cfg).toISOString(),
    lifetimeLeft: Math.max(0, seats - lifetimeSold(db)),
    lifetimeSeats: seats,
  };
}
