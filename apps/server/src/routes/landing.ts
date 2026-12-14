import { randomInt } from 'node:crypto';

import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';

import { startLandingJobs } from '../admin/landing-stats';
import { nowIso, type Db } from '../db';
import { ARMS, offerOpen, type OfferConfig } from '../offer';

/** Crawlers, link previews and scripts: their visits aren't people. */
export const BOT =
  /bot|crawl|spider|slurp|headless|lighthouse|pingdom|preview|facebookexternalhit|embedly|curl|wget|python|httpclient|go-http|okhttp|java\//i;

export function deviceOf(ua: string): 'mobile' | 'tablet' | 'desktop' {
  if (/ipad|tablet|kindle|silk|playbook/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) return 'tablet';
  if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(ua)) return 'mobile';
  return 'desktop';
}

const id = z.string().regex(/^[A-Za-z0-9_-]{6,64}$/);
const short = (n: number) => z.string().max(n).optional();
const Event = z.object({
  name: z.enum([
    'page_view',
    'section_view',
    'store_click',
    'faq_open',
    'offer_view',
    'offer_checkout',
    'start_view',
    'start_checkout',
    'tester_open',
    'tester_submit',
    'tester_verified',
  ]),
  visitor_id: id.optional(),
  session_id: id.optional(),
  path: short(200),
  referrer: short(500),
  utm_source: short(100),
  utm_medium: short(100),
  utm_campaign: short(100),
  utm_content: short(100),
  arm: z.enum(ARMS).optional(),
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
/** An event to store: one from the page, or start_assign, which only /go/start writes. */
type Event = Omit<z.infer<typeof Event>, 'name'> & { name: z.infer<typeof Event>['name'] | 'start_assign' };

const PLACEMENT = /^[a-z_]{2,20}$/;

export function country(c: Context): string | null {
  const v = c.req.header('cf-ipcountry') ?? c.req.header('x-country');
  return v && /^[A-Za-z]{2}$/.test(v) ? v.toUpperCase() : null;
}

function insert(db: Db, c: Context, e: Event) {
  db.prepare(
    `INSERT INTO landing_events (at, name, visitor_id, session_id, path, referrer, utm_source, utm_medium, utm_campaign,
       utm_content, arm, device, country, section, store, placement, question_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    e.utm_content || null,
    e.arm ?? null,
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
 * POST /e takes page_view, section_view, store_click, faq_open, the offer's offer_view and offer_checkout and the
 * founding offer's start_view and start_checkout, and the Android tester dialog's tester_open, tester_submit and
 * tester_verified; GET /go/ios|android?p=hero counts the store click and redirects
 * to the store, so clicks count even with an ad blocker. GET /go/start sends an ad's visitor to one of the
 * founding offer's pages, picked at random.
 */
export function landingRoutes({ db, offer = {} }: { db: Db; offer?: OfferConfig }) {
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

  /** ?arm= picks the page (for testing); the rest of the query (UTMs, fbclid) goes along. */
  r.get('/go/start', (c) => {
    c.header('cache-control', 'no-store');
    const query = new URL(c.req.url).searchParams;
    const asked = query.get('arm');
    query.delete('arm');
    const qs = query.toString() ? `?${query}` : '';
    if (!offerOpen(offer)) return c.redirect(`/${qs}`, 302);
    const arm = ARMS.find((a) => a === asked) ?? ARMS[randomInt(ARMS.length)];
    if (!BOT.test(c.req.header('user-agent') ?? '')) {
      const utm = (k: string) => query.get(k)?.slice(0, 100) || undefined;
      insert(db, c, {
        name: 'start_assign',
        arm,
        path: `/start/${arm}/`,
        utm_source: utm('utm_source'),
        utm_medium: utm('utm_medium'),
        utm_campaign: utm('utm_campaign'),
        utm_content: utm('utm_content'),
        referrer: c.req.header('referer')?.slice(0, 500),
      });
    }
    return c.redirect(`/start/${arm}/${qs}`, 302);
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
