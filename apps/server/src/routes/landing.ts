import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';

import { startLandingJobs } from '../admin/landing-stats';
import { nowIso, type Db } from '../db';

/** Crawlers, link previews and scripts: their visits aren't people. */
const BOT =
  /bot|crawl|spider|slurp|headless|lighthouse|pingdom|preview|facebookexternalhit|embedly|curl|wget|python|httpclient|go-http|okhttp|java\//i;

export function deviceOf(ua: string): 'mobile' | 'tablet' | 'desktop' {
  if (/ipad|tablet|kindle|silk|playbook/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) return 'tablet';
  if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(ua)) return 'mobile';
  return 'desktop';
}

const id = z.string().regex(/^[A-Za-z0-9_-]{6,64}$/);
const short = (n: number) => z.string().max(n).optional();
const Event = z.object({
  name: z.enum(['page_view', 'section_view', 'store_click', 'faq_open', 'offer_view', 'offer_checkout']),
  visitor_id: id.optional(),
  session_id: id.optional(),
  path: short(200),
  referrer: short(500),
  utm_source: short(100),
  utm_medium: short(100),
  utm_campaign: short(100),
  section: z
    .string()
    .regex(/^[a-z_]{2,30}$/)
    .optional(),
  store: z.enum(['ios', 'android', 'other']).optional(),
  placement: z
    .string()
    .regex(/^[a-z_]{2,20}$/)
    .optional(),
  question_id: short(80),
});
type Event = z.infer<typeof Event>;

const PLACEMENT = /^[a-z_]{2,20}$/;

function country(c: Context): string | null {
  const v = c.req.header('cf-ipcountry') ?? c.req.header('x-country');
  return v && /^[A-Za-z]{2}$/.test(v) ? v.toUpperCase() : null;
}

function insert(db: Db, c: Context, e: Event) {
  db.prepare(
    `INSERT INTO landing_events (at, name, visitor_id, session_id, path, referrer, utm_source, utm_medium, utm_campaign,
       device, country, section, store, placement, question_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    nowIso(),
    e.name,
    e.visitor_id ?? null,
    e.session_id ?? null,
    e.path ?? null,
    e.referrer || null,
    e.utm_source || null,
    e.utm_medium || null,
    e.utm_campaign || null,
    deviceOf(c.req.header('user-agent') ?? ''),
    country(c),
    e.section ?? null,
    e.store ?? null,
    e.placement ?? null,
    e.question_id ?? null,
  );
}

/** Where a store button goes, with the landing campaign so installs can be traced to the button. */
export function storeUrl(
  store: 'ios' | 'android',
  placement: string,
  env: Record<string, string | undefined> = process.env,
) {
  const base = store === 'ios' ? env.DS_APP_STORE_URL : env.DS_PLAY_STORE_URL;
  if (!base) return 'https://dinnershelf.com/#download';
  const u = new URL(base);
  if (store === 'ios') u.searchParams.set('ct', `landing_${placement}`);
  else u.searchParams.set('referrer', `utm_source=landing&utm_content=${placement}`);
  return u.toString();
}

/**
 * The landing page's analytics, on the site's own domain (Caddy sends /e and /go/* here):
 * POST /e takes page_view, section_view, store_click, faq_open and the offer's offer_view and offer_checkout; GET /go/ios|android?p=hero
 * counts the store click and redirects to the store, so clicks count even with an ad blocker.
 */
export function landingRoutes({ db }: { db: Db }) {
  startLandingJobs(db);
  const r = new Hono();

  r.post('/e', bodyLimit({ maxSize: 4 * 1024 }), async (c) => {
    if (BOT.test(c.req.header('user-agent') ?? '')) return c.body(null, 204);
    // sendBeacon posts text/plain; parse the text whatever the content type says.
    let data: unknown;
    try {
      data = JSON.parse(await c.req.text());
    } catch {
      return c.json({ ok: false }, 400);
    }
    const list = Array.isArray(data) ? data.slice(0, 20) : [data];
    const events = list.map((d) => Event.safeParse(d)).filter((p) => p.success);
    if (events.length === 0) return c.json({ ok: false }, 400);
    db.transaction(() => {
      for (const p of events) insert(db, c, p.data!);
    })();
    return c.body(null, 204);
  });

  r.get('/go/:store', (c) => {
    const store = c.req.param('store');
    if (store !== 'ios' && store !== 'android') return c.redirect('https://dinnershelf.com/', 302);
    const p = c.req.query('p') ?? '';
    const placement = PLACEMENT.test(p) ? p : 'unknown';
    if (!BOT.test(c.req.header('user-agent') ?? '')) {
      const s = c.req.query('s');
      const v = c.req.query('v');
      insert(db, c, {
        name: 'store_click',
        store,
        placement,
        session_id: s && id.safeParse(s).success ? s : undefined,
        visitor_id: v && id.safeParse(v).success ? v : undefined,
        referrer: c.req.header('referer')?.slice(0, 500),
      });
    }
    c.header('cache-control', 'no-store');
    return c.redirect(storeUrl(store, placement), 302);
  });

  return r;
}
