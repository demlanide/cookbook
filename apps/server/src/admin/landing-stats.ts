/**
 * Landing analytics (A1): raw events from the landing page (POST /e, GET /go/:store) rolled up
 * into daily aggregates (landing_daily), and the report the admin screen reads.
 *
 * Sessions without a single section_view are left out of every number: bots that slipped past the
 * User-Agent filter and visitors who bounced before anything rendered.
 */
import type { Db } from '../db';
import { ARMS } from '../offer';

/** Landing sections in page order, as the page reports them in section_view. */
export const SECTIONS: { id: string; label: string }[] = [
  { id: 'hero', label: 'Hero' },
  { id: 'sources', label: 'Save recipes from' },
  { id: 'two_in_one', label: '2 in 1' },
  { id: 'how', label: 'How it works' },
  { id: 'plan', label: 'Week planner' },
  { id: 'track', label: 'AI food log' },
  { id: 'features', label: 'Features' },
  { id: 'widgets', label: 'Widgets' },
  { id: 'statement', label: 'Statement' },
  { id: 'pricing', label: 'Pricing' },
  { id: 'journal', label: 'Journal' },
  { id: 'faq', label: 'FAQ' },
  { id: 'cta', label: 'Get the app' },
  { id: 'footer', label: 'Footer' },
];

export const SOURCE_GROUPS = ['TikTok', 'Instagram', 'Pinterest', 'Organic search', 'Referral', 'Direct'] as const;
export type SourceGroup = (typeof SOURCE_GROUPS)[number];

/** utm_source first, else the referrer's host: TikTok, Instagram, Pinterest, Organic search, Referral or Direct. */
export function sourceGroup(utmSource: string | null, referrer: string | null): SourceGroup {
  const s = (utmSource ?? '').toLowerCase();
  let host = '';
  try {
    host = referrer ? new URL(referrer).hostname.toLowerCase() : '';
  } catch {
    host = '';
  }
  const hay = s || host;
  if (!hay) return 'Direct';
  if (/tiktok/.test(hay)) return 'TikTok';
  if (/instagram|^ig$|l\.instagram/.test(hay)) return 'Instagram';
  if (/pinterest|pin\.it/.test(hay)) return 'Pinterest';
  if (/google|bing|duckduckgo|yahoo|yandex|ecosia|baidu|search/.test(hay)) return 'Organic search';
  if (host && /dinnershelf\.com$/.test(host)) return 'Direct';
  return 'Referral';
}

const day = (iso: string) => iso.slice(0, 10);
export const dayKey = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => dayKey(new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000));

type Ev = {
  at: string;
  name: string;
  visitor_id: string | null;
  session_id: string | null;
  referrer: string | null;
  utm_source: string | null;
  device: string | null;
  section: string | null;
  store: string | null;
  placement: string | null;
  question_id: string | null;
};

/**
 * Rebuilds landing_daily for the days from `from` to `to` (inclusive, "YYYY-MM-DD") out of the raw
 * events. Idempotent: the days are cleared first.
 */
export function aggregateLanding(db: Db, from: string, to: string) {
  const events = db
    .prepare(
      `SELECT at, name, visitor_id, session_id, referrer, utm_source, device, section, store, placement, question_id
       FROM landing_events WHERE at >= ? AND at < ? ORDER BY at`,
    )
    .all(`${from}T00:00:00.000Z`, `${addDays(to, 1)}T00:00:00.000Z`) as Ev[];

  type Session = {
    day: string;
    visitor: string;
    device: string;
    source: SourceGroup;
    sourced: boolean;
    sections: Set<string>;
    clicked: boolean;
  };
  const sessions = new Map<string, Session>();
  const clicks = new Map<string, number>();
  const faq = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

  for (const e of events) {
    const sid = e.session_id ?? `anon:${e.visitor_id ?? e.at}`;
    let s = sessions.get(sid);
    if (!s) {
      s = {
        day: day(e.at),
        visitor: e.visitor_id ?? sid,
        device: e.device ?? 'desktop',
        source: 'Direct',
        sourced: false,
        sections: new Set(),
        clicked: false,
      };
      sessions.set(sid, s);
    }
    if (e.name === 'page_view' && !s.sourced) {
      s.source = sourceGroup(e.utm_source, e.referrer);
      s.sourced = true;
    }
    if (e.name === 'section_view' && e.section) s.sections.add(e.section);
    if (e.name === 'store_click') {
      s.clicked = s.clicked || e.store === 'ios' || e.store === 'android';
      bump(clicks, `${day(e.at)}|${e.store ?? 'other'}|${e.placement ?? ''}`);
    }
    if (e.name === 'faq_open' && e.question_id) bump(faq, `${day(e.at)}|${e.question_id}`);
  }

  const rows = new Map<string, number>();
  const add = (d: string, metric: string, dim1 = '', dim2 = '', n = 1) => {
    const k = `${d}|${metric}|${dim1}|${dim2}`;
    rows.set(k, (rows.get(k) ?? 0) + n);
  };
  const visitorsByDay = new Map<string, Set<string>>();
  const visitorsByDayDevice = new Map<string, Set<string>>();
  for (const s of sessions.values()) {
    if (s.sections.size === 0) continue; // never rendered a section: bot or bounce
    const vk = s.day;
    if (!visitorsByDay.has(vk)) visitorsByDay.set(vk, new Set());
    visitorsByDay.get(vk)!.add(s.visitor);
    const dk = `${s.day}|${s.device}`;
    if (!visitorsByDayDevice.has(dk)) visitorsByDayDevice.set(dk, new Set());
    visitorsByDayDevice.get(dk)!.add(s.visitor);
    add(s.day, 'sessions');
    add(s.day, 'sessions_device', s.device);
    add(s.day, 'sessions_source', s.source);
    if (s.clicked) {
      add(s.day, 'click_sessions');
      add(s.day, 'click_sessions_source', s.source);
    }
    for (const sec of s.sections) add(s.day, 'section_sessions', sec, s.device);
  }
  for (const [d, set] of visitorsByDay) add(d, 'visitors', '', '', set.size);
  for (const [k, set] of visitorsByDayDevice) {
    const [d, device] = k.split('|');
    add(d, 'visitors_device', device, '', set.size);
  }
  for (const [k, n] of clicks) {
    const [d, store, placement] = k.split('|');
    add(d, 'clicks', store, placement, n);
  }
  for (const [k, n] of faq) {
    const [d, q] = k.split('|');
    add(d, 'faq_open', q, '', n);
  }

  db.transaction(() => {
    db.prepare('DELETE FROM landing_daily WHERE day BETWEEN ? AND ?').run(from, to);
    const ins = db.prepare('INSERT INTO landing_daily (day, metric, dim1, dim2, value) VALUES (?, ?, ?, ?, ?)');
    for (const [k, v] of rows) {
      const [d, metric, dim1, dim2] = k.split('|');
      ins.run(d, metric, dim1, dim2, v);
    }
  })();
}

/** Raw events are kept 13 months; the daily aggregates stay. */
export function cleanupLanding(db: Db, now = new Date()) {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - 13);
  db.prepare('DELETE FROM landing_events WHERE at < ?').run(cutoff.toISOString());
}

let started = false;
/** Hourly: re-aggregate yesterday and today, drop old raw events. Once per process, never in tests. */
export function startLandingJobs(db: Db) {
  if (started || process.env.VITEST || process.env.NODE_ENV === 'test') return;
  started = true;
  const run = () => {
    try {
      const today = dayKey(new Date());
      aggregateLanding(db, addDays(today, -1), today);
      cleanupLanding(db);
    } catch (err) {
      console.error('landing aggregation failed', err);
    }
  };
  run();
  setInterval(run, 3_600_000).unref();
}

export const RANGES = { '7d': 7, '30d': 30, '90d': 90 } as const;
export type Range = keyof typeof RANGES;
export const parseRange = (r: string | undefined): Range => (r && r in RANGES ? (r as Range) : '30d');

export type Device = 'all' | 'mobile' | 'desktop' | 'tablet';

export type LandingReport = {
  range: Range;
  from: string;
  to: string;
  visitors: number;
  uniqueVisitors: number;
  previousVisitors: number;
  sessions: number;
  storeClicks: { ios: number; android: number; other: number };
  clickSessions: number;
  storeCtr: number | null;
  days: { day: string; visitors: number; clicks: number }[];
  sources: { name: SourceGroup; sessions: number; share: number; ctr: number | null }[];
  devices: { name: string; share: number }[];
  scroll: { id: string; label: string; share: number }[];
  /** The last section at least half the visitors reach. */
  medianReach: string | null;
  biggestDrop: { from: string; to: string; points: number } | null;
  buttons: {
    store: 'ios' | 'android' | 'other';
    placement: string;
    clicks: number;
    ctr: number | null;
    share: number;
  }[];
  faq: { question: string; opens: number }[];
  /** The founding offer's /start pages, by arm and by ad (utm_content). */
  offer: { arms: OfferFunnel[]; ads: OfferFunnel[] };
};

export type OfferFunnel = {
  /** The arm, or the ad's utm_content ('' when there was none). */
  key: string;
  /** Visitors /go/start sent to the page (ad clicks). */
  assigned: number;
  /** Sessions that viewed the page, and that went on to Checkout. */
  views: number;
  checkouts: number;
  /** Paid Checkouts and what they charged, refunded ones left out. */
  purchases: number;
  revenueCents: number;
};

/** The /start funnel between two ISO times, by arm or by utm_content; straight from the raw events. */
export function offerFunnel(db: Db, from: string, to: string, by: 'arm' | 'utm_content'): OfferFunnel[] {
  const rows = new Map<string, OfferFunnel>();
  const row = (key: string) => {
    if (!rows.has(key)) rows.set(key, { key, assigned: 0, views: 0, checkouts: 0, purchases: 0, revenueCents: 0 });
    return rows.get(key)!;
  };
  if (by === 'arm') for (const a of ARMS) row(a);
  const events = db
    .prepare(
      `SELECT coalesce(${by}, '') AS k, name, count(DISTINCT coalesce(session_id, visitor_id, 'e' || id)) AS n
       FROM landing_events WHERE name IN ('start_assign', 'start_view', 'start_checkout') AND at >= ? AND at < ?
       GROUP BY k, name`,
    )
    .all(from, to) as { k: string; name: string; n: number }[];
  for (const e of events) {
    const r = row(e.k);
    if (e.name === 'start_assign') r.assigned = e.n;
    else if (e.name === 'start_view') r.views = e.n;
    else r.checkouts = e.n;
  }
  const buys = db
    .prepare(
      `SELECT coalesce(${by}, '') AS k, count(*) AS n, sum(amount_cents) AS cents FROM offer_purchases
       WHERE refunded = 0 AND at >= ? AND at < ? GROUP BY k`,
    )
    .all(from, to) as { k: string; n: number; cents: number }[];
  for (const b of buys) Object.assign(row(b.k), { purchases: b.n, revenueCents: b.cents });
  const list = [...rows.values()];
  return by === 'arm' ? list : list.sort((a, b) => b.views - a.views || b.purchases - a.purchases);
}

/** Everything A1 shows, for the last `range` days up to and including `today`. */
export function landingReport(db: Db, range: Range, device: Device = 'all', today = dayKey(new Date())): LandingReport {
  const n = RANGES[range];
  const from = addDays(today, -(n - 1));
  const rows = db
    .prepare('SELECT day, metric, dim1, dim2, value FROM landing_daily WHERE day BETWEEN ? AND ?')
    .all(from, today) as { day: string; metric: string; dim1: string; dim2: string; value: number }[];
  const sum = (metric: string, pred: (r: (typeof rows)[number]) => boolean = () => true) =>
    rows.filter((r) => r.metric === metric && pred(r)).reduce((s, r) => s + r.value, 0);

  const prevFrom = addDays(from, -n);
  const previousVisitors = (
    db
      .prepare(
        `SELECT coalesce(sum(value), 0) AS v FROM landing_daily WHERE metric = 'visitors' AND day BETWEEN ? AND ?`,
      )
      .get(prevFrom, addDays(from, -1)) as { v: number }
  ).v;
  const uniqueVisitors = (
    db
      .prepare(
        `SELECT count(DISTINCT coalesce(visitor_id, session_id)) AS n FROM landing_events
         WHERE name = 'section_view' AND at >= ? AND at < ?`,
      )
      .get(`${from}T00:00:00.000Z`, `${addDays(today, 1)}T00:00:00.000Z`) as { n: number }
  ).n;

  const visitors = sum('visitors');
  const sessions = sum('sessions');
  const clickSessions = sum('click_sessions');
  const storeClicks = {
    ios: sum('clicks', (r) => r.dim1 === 'ios'),
    android: sum('clicks', (r) => r.dim1 === 'android'),
    other: sum('clicks', (r) => r.dim1 === 'other'),
  };

  const days: LandingReport['days'] = [];
  for (let i = 0; i < n; i++) {
    const d = addDays(from, i);
    days.push({
      day: d,
      visitors: sum('visitors', (r) => r.day === d),
      clicks: sum('clicks', (r) => r.day === d && (r.dim1 === 'ios' || r.dim1 === 'android')),
    });
  }

  const sources = SOURCE_GROUPS.map((name) => {
    const s = sum('sessions_source', (r) => r.dim1 === name);
    const c = sum('click_sessions_source', (r) => r.dim1 === name);
    return { name, sessions: s, share: sessions ? s / sessions : 0, ctr: s ? c / s : null };
  })
    .filter((s) => s.sessions > 0)
    .sort((a, b) => b.sessions - a.sessions);

  const devices = ['mobile', 'desktop', 'tablet']
    .map((name) => ({ name, share: sessions ? sum('sessions_device', (r) => r.dim1 === name) / sessions : 0 }))
    .filter((d) => d.share > 0);

  const deviceSessions = device === 'all' ? sessions : sum('sessions_device', (r) => r.dim1 === device);
  const sectionSessions = (id: string) =>
    sum('section_sessions', (r) => r.dim1 === id && (device === 'all' || r.dim2 === device));
  const scroll = SECTIONS.map((s) => ({
    ...s,
    share: deviceSessions ? sectionSessions(s.id) / deviceSessions : 0,
  })).filter((s) => s.id !== 'widgets' || s.share > 0);
  const medianReach = [...scroll].reverse().find((s) => s.share >= 0.5)?.label ?? null;
  let biggestDrop: LandingReport['biggestDrop'] = null;
  for (let i = 1; i < scroll.length; i++) {
    const points = Math.round((scroll[i - 1].share - scroll[i].share) * 100);
    if (points > 0 && (!biggestDrop || points > biggestDrop.points))
      biggestDrop = { from: scroll[i - 1].label, to: scroll[i].label, points };
  }

  // CTR of a button: its clicks ÷ sessions that saw its section (the header is seen by every session).
  const seen = (placement: string) =>
    placement === 'header' || placement === 'menu'
      ? sessions
      : sum('section_sessions', (r) => r.dim1 === (placement === 'statement' ? 'statement' : placement));
  const buttonRows = new Map<string, number>();
  for (const r of rows.filter((x) => x.metric === 'clicks')) {
    const k = `${r.dim1}|${r.dim2}`;
    buttonRows.set(k, (buttonRows.get(k) ?? 0) + r.value);
  }
  const allClicks = storeClicks.ios + storeClicks.android + storeClicks.other;
  const buttons = [...buttonRows.entries()]
    .map(([k, clicks]) => {
      const [store, placement] = k.split('|') as ['ios' | 'android' | 'other', string];
      const base = seen(placement);
      return { store, placement, clicks, ctr: base ? clicks / base : null, share: allClicks ? clicks / allClicks : 0 };
    })
    .sort((a, b) => b.clicks - a.clicks);

  const faqRows = new Map<string, number>();
  for (const r of rows.filter((x) => x.metric === 'faq_open'))
    faqRows.set(r.dim1, (faqRows.get(r.dim1) ?? 0) + r.value);
  const faq = [...faqRows.entries()]
    .map(([question, opens]) => ({ question, opens }))
    .sort((a, b) => b.opens - a.opens);

  const span = [`${from}T00:00:00.000Z`, `${addDays(today, 1)}T00:00:00.000Z`] as const;
  const offer = { arms: offerFunnel(db, ...span, 'arm'), ads: offerFunnel(db, ...span, 'utm_content') };

  return {
    range,
    from,
    to: today,
    visitors,
    uniqueVisitors,
    previousVisitors,
    sessions,
    storeClicks,
    clickSessions,
    storeCtr: sessions ? clickSessions / sessions : null,
    days,
    sources,
    devices,
    scroll,
    medianReach,
    biggestDrop,
    buttons,
    faq,
    offer,
  };
}
