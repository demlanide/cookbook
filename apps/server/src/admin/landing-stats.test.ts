import { describe, expect, it } from 'vitest';

import { createApp } from '../app';
import { openDb, type Db } from '../db';
import { deviceOf, storeUrl } from '../routes/landing';

import { adminSetup } from './admin.test';
import { aggregateLanding, cleanupLanding, dayKey, landingReport, sourceGroup } from './landing-stats';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';

const events = (db: Db) =>
  db.prepare('SELECT * FROM landing_events ORDER BY id').all() as {
    name: string;
    device: string;
    country: string | null;
    session_id: string | null;
    visitor_id: string | null;
    store: string | null;
    placement: string | null;
    section: string | null;
  }[];

function beacon(
  app: ReturnType<typeof adminSetup>['app'],
  body: unknown,
  ua = IPHONE,
  headers: Record<string, string> = {},
) {
  return app.request('/e', {
    method: 'POST',
    headers: { 'content-type': 'text/plain', 'user-agent': ua, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** A session's events, written as the page script and /go would. */
function visit(
  db: Db,
  at: string,
  s: {
    sid: string;
    vid: string;
    device: string;
    utm?: string;
    referrer?: string;
    sections: string[];
    clicks?: [string, string][];
  },
) {
  const ins = db.prepare(
    `INSERT INTO landing_events (at, name, visitor_id, session_id, device, utm_source, referrer, section, store, placement)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  ins.run(at, 'page_view', s.vid, s.sid, s.device, s.utm ?? null, s.referrer ?? null, null, null, null);
  for (const sec of s.sections) ins.run(at, 'section_view', s.vid, s.sid, s.device, null, null, sec, null, null);
  for (const [store, placement] of s.clicks ?? [])
    ins.run(at, 'store_click', s.vid, s.sid, s.device, null, null, null, store, placement);
}

describe('landing events (/e and /go)', () => {
  it('stores beacons with the device and country, one or a batch', async () => {
    const { app, db } = adminSetup();
    const base = { visitor_id: 'visitor123', session_id: 'session123', path: '/' };
    expect(
      (await beacon(app, { name: 'page_view', ...base, utm_source: 'tiktok' }, IPHONE, { 'cf-ipcountry': 'US' }))
        .status,
    ).toBe(204);
    expect(
      (
        await beacon(
          app,
          [
            { name: 'section_view', ...base, section: 'hero' },
            { name: 'faq_open', ...base, question_id: 'q2' },
            { name: 'store_click', ...base, store: 'other', placement: 'pricing' },
          ],
          MAC,
        )
      ).status,
    ).toBe(204);
    const rows = events(db);
    expect(rows.map((r) => r.name)).toEqual(['page_view', 'section_view', 'faq_open', 'store_click']);
    expect(rows[0]).toMatchObject({ device: 'mobile', country: 'US', session_id: 'session123' });
    expect(rows[1]).toMatchObject({ device: 'desktop', section: 'hero' });
  });

  it('refuses junk and quietly drops bots', async () => {
    const { app, db } = adminSetup();
    expect((await beacon(app, 'not json')).status).toBe(400);
    expect((await beacon(app, { name: 'purchase' })).status).toBe(400);
    expect((await beacon(app, { name: 'section_view', section: 'Hero<script>' })).status).toBe(400);
    expect((await beacon(app, { name: 'page_view', visitor_id: 'x' })).status).toBe(400);
    expect((await beacon(app, { name: 'page_view' }, 'Googlebot/2.1 (+http://www.google.com/bot.html)')).status).toBe(
      204,
    );
    expect((await beacon(app, 'x'.repeat(5000))).status).toBe(413);
    expect(events(db)).toHaveLength(0);
  });

  it('/go counts the click and sends people on to the store', async () => {
    const { app, db } = adminSetup();
    const res = await app.request('/go/ios?p=hero&s=session123&v=visitor123', { headers: { 'user-agent': IPHONE } });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBeTruthy();
    expect(res.headers.get('cache-control')).toBe('no-store');
    await app.request('/go/android?p=<b>', { headers: { 'user-agent': MAC } });
    await app.request('/go/ios?p=cta', { headers: { 'user-agent': 'facebookexternalhit/1.1' } });
    expect((await app.request('/go/windows')).headers.get('location')).toBe('https://dinnershelf.com/');
    expect(events(db)).toEqual([
      expect.objectContaining({
        name: 'store_click',
        store: 'ios',
        placement: 'hero',
        session_id: 'session123',
        visitor_id: 'visitor123',
        device: 'mobile',
      }),
      expect.objectContaining({ store: 'android', placement: 'unknown', session_id: null }),
    ]);
  });

  it('tags store links with the placement', () => {
    const env = {
      DS_APP_STORE_URL: 'https://apps.apple.com/app/id123',
      DS_PLAY_STORE_URL: 'https://play.google.com/store/apps/details?id=com.dinnershelf',
    };
    expect(storeUrl('ios', 'hero', env)).toBe('https://apps.apple.com/app/id123?ct=landing_hero');
    expect(storeUrl('android', 'cta', env)).toContain('referrer=utm_source%3Dlanding%26utm_content%3Dcta');
    expect(storeUrl('ios', 'hero', {})).toBe('https://dinnershelf.com/#download');
    expect(deviceOf(IPHONE)).toBe('mobile');
    expect(deviceOf('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)')).toBe('tablet');
    expect(deviceOf(MAC)).toBe('desktop');
  });
});

describe('landing aggregation', () => {
  it('rolls raw events into days and reports the funnel of the page', () => {
    const { db } = adminSetup();
    const today = dayKey(new Date());
    const at = `${today}T10:00:00.000Z`;
    visit(db, at, {
      sid: 's1',
      vid: 'v1',
      device: 'mobile',
      utm: 'tiktok',
      sections: ['hero', 'sources', 'pricing'],
      clicks: [
        ['ios', 'hero'],
        ['ios', 'hero'],
      ],
    });
    visit(db, at, { sid: 's2', vid: 'v2', device: 'desktop', sections: ['hero'], clicks: [['other', 'header']] });
    visit(db, at, {
      sid: 's3',
      vid: 'v1',
      device: 'mobile',
      referrer: 'https://www.google.com/',
      sections: ['hero', 'sources'],
    });
    visit(db, at, { sid: 's4', vid: 'v4', device: 'desktop', sections: [] }); // bounced: never saw a section

    aggregateLanding(db, today, today);
    aggregateLanding(db, today, today); // idempotent
    const rep = landingReport(db, '7d', 'all', today);
    expect(rep.visitors).toBe(2);
    expect(rep.uniqueVisitors).toBe(2);
    expect(rep.sessions).toBe(3);
    expect(rep.storeClicks).toEqual({ ios: 2, android: 0, other: 1 });
    expect(rep.clickSessions).toBe(1);
    expect(rep.storeCtr).toBeCloseTo(1 / 3);
    expect(rep.days.at(-1)).toEqual({ day: today, visitors: 2, clicks: 2 });
    expect(rep.sources.map((s) => [s.name, s.sessions])).toEqual(
      expect.arrayContaining([
        ['TikTok', 1],
        ['Direct', 1],
        ['Organic search', 1],
      ]),
    );
    expect(rep.sources.find((s) => s.name === 'TikTok')?.ctr).toBe(1);
    expect(rep.scroll.find((s) => s.id === 'hero')?.share).toBe(1);
    expect(rep.scroll.find((s) => s.id === 'pricing')?.share).toBeCloseTo(1 / 3);
    const hero = rep.buttons.find((b) => b.store === 'ios' && b.placement === 'hero');
    expect(hero).toMatchObject({ clicks: 2, ctr: 2 / 3 });
    expect(rep.buttons.find((b) => b.placement === 'header')?.ctr).toBeCloseTo(1 / 3);

    const mobile = landingReport(db, '7d', 'mobile', today);
    expect(mobile.scroll.find((s) => s.id === 'sources')?.share).toBe(1);
  });

  it('sorts traffic into sources', () => {
    expect(sourceGroup('tiktok', null)).toBe('TikTok');
    expect(sourceGroup(null, 'https://l.instagram.com/')).toBe('Instagram');
    expect(sourceGroup(null, 'https://www.bing.com/search')).toBe('Organic search');
    expect(sourceGroup(null, 'https://someblog.example/post')).toBe('Referral');
    expect(sourceGroup(null, null)).toBe('Direct');
  });

  it('drops raw events after 13 months and keeps the daily numbers', () => {
    const { db } = adminSetup();
    const now = new Date('2026-11-06T12:00:00Z');
    visit(db, '2025-09-01T10:00:00.000Z', { sid: 'old1', vid: 'v1', device: 'mobile', sections: ['hero'] });
    visit(db, '2025-12-01T10:00:00.000Z', { sid: 'new1', vid: 'v2', device: 'mobile', sections: ['hero'] });
    aggregateLanding(db, '2025-09-01', '2025-09-01');
    cleanupLanding(db, now);
    expect(events(db).map((e) => e.session_id)).toEqual(['new1', 'new1']);
    expect(
      db.prepare(`SELECT value FROM landing_daily WHERE day = '2025-09-01' AND metric = 'visitors'`).get(),
    ).toEqual({ value: 1 });
  });
});

describe('admin landing screen', () => {
  it('shows the numbers to the owner and the analyst, and as JSON and CSV', async () => {
    const { db, app, as } = adminSetup();
    const today = dayKey(new Date());
    visit(db, `${today}T09:00:00.000Z`, {
      sid: 's1',
      vid: 'v1',
      device: 'mobile',
      utm: 'tiktok',
      sections: ['hero', 'pricing'],
      clicks: [['ios', 'hero']],
    });

    const owner = await as('correct horse battery');
    const page = await owner.get('/admin/landing?range=7d&device=mobile');
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('Visitors per day');
    expect(html).toContain('TikTok');
    expect(html).toContain('Store button clicks');

    const analyst = await as('numbers only please');
    const json = (await (await analyst.get('/admin/v1/analytics/landing?range=7d')).json()) as {
      ok: boolean;
      visitors: number;
      storeClicks: { ios: number };
    };
    expect(json).toMatchObject({ ok: true, visitors: 1, storeClicks: { ios: 1 } });

    const csv = await owner.get('/admin/landing/export.csv?range=7d');
    expect(csv.headers.get('content-type')).toContain('text/csv');
    expect(await csv.text()).toContain(`${today},1,1`);

    expect((await app.request('/admin/v1/analytics/landing')).status).toBe(401);
  });
});

describe('founding offer pages (/go/start and the /start events)', () => {
  const offerApp = (offerEndsAt = '2999-01-01T00:00:00Z') => {
    const db = openDb(':memory:');
    return { db, app: createApp({ db, billing: { offerEndsAt }, fetchCover: async () => null }) };
  };
  const go = (app: ReturnType<typeof offerApp>['app'], query = '', ua = IPHONE) =>
    app.request(`/go/start${query}`, { headers: { 'user-agent': ua } });

  it('sends each ad click to one of the three pages, evenly at random, and counts it', async () => {
    const { app, db } = offerApp();
    const seen: Record<string, number> = { year: 0, lifetime: 0, founding: 0 };
    for (let i = 0; i < 900; i++) {
      const res = await go(app);
      expect(res.status).toBe(302);
      const arm = /^\/start\/(\w+)\/$/.exec(res.headers.get('location') ?? '')?.[1] ?? 'none';
      seen[arm] = (seen[arm] ?? 0) + 1;
    }
    expect(Object.keys(seen)).toEqual(['year', 'lifetime', 'founding']);
    for (const n of Object.values(seen)) expect(n).toBeGreaterThan(240);
    for (const n of Object.values(seen)) expect(n).toBeLessThan(360);
    const counted = db
      .prepare(`SELECT arm, count(*) AS n FROM landing_events WHERE name = 'start_assign' GROUP BY arm`)
      .all() as { arm: string; n: number }[];
    expect(Object.fromEntries(counted.map((r) => [r.arm, r.n]))).toEqual(seen);
  });

  it('carries the query through, honours ?arm=, and leaves bots out of the numbers', async () => {
    const { app, db } = offerApp();
    const res = await go(app, '?utm_source=meta&utm_campaign=founding&utm_content=ad_7&arm=lifetime&fbclid=IwAR1_x-Y');
    expect(res.headers.get('location')).toBe(
      '/start/lifetime/?utm_source=meta&utm_campaign=founding&utm_content=ad_7&fbclid=IwAR1_x-Y',
    );
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await go(app, '?arm=founding')).headers.get('location')).toBe('/start/founding/');
    expect((await go(app, '?arm=nope')).headers.get('location')).toMatch(/^\/start\/(year|lifetime|founding)\/$/);
    await go(app, '?arm=year', 'facebookexternalhit/1.1');
    expect(
      db.prepare(`SELECT arm, utm_source, utm_campaign, utm_content, device FROM landing_events ORDER BY id`).all(),
    ).toEqual([
      { arm: 'lifetime', utm_source: 'meta', utm_campaign: 'founding', utm_content: 'ad_7', device: 'mobile' },
      { arm: 'founding', utm_source: null, utm_campaign: null, utm_content: null, device: 'mobile' },
      expect.objectContaining({ utm_source: null }),
    ]);
  });

  it('sends people to the home page once the offer has ended', async () => {
    const { app, db } = offerApp('2020-01-01T00:00:00Z');
    expect((await go(app, '?utm_source=meta&arm=year')).headers.get('location')).toBe('/?utm_source=meta');
    expect((await go(app)).headers.get('location')).toBe('/');
    expect(events(db)).toHaveLength(0);
  });

  it('takes start_view and start_checkout with the arm and the ad', async () => {
    const { app, db } = adminSetup();
    const base = { visitor_id: 'visitor123', session_id: 'session123', path: '/start/year/', arm: 'year' };
    expect(
      (
        await beacon(app, [
          { name: 'start_view', ...base, utm_source: 'meta', utm_content: 'ad_7' },
          { name: 'start_checkout', ...base, utm_content: 'ad_7', placement: 'lifetime' },
        ])
      ).status,
    ).toBe(204);
    expect((await beacon(app, { name: 'start_view', ...base, arm: 'monthly' })).status).toBe(400);
    expect((await beacon(app, { name: 'start_assign', ...base })).status).toBe(400);
    expect(db.prepare('SELECT name, arm, utm_content FROM landing_events ORDER BY id').all()).toEqual([
      { name: 'start_view', arm: 'year', utm_content: 'ad_7' },
      { name: 'start_checkout', arm: 'year', utm_content: 'ad_7' },
    ]);
  });
});

describe('founding offer funnel', () => {
  function offerData(db: Db, at: string) {
    const ev = db.prepare(
      `INSERT INTO landing_events (at, name, session_id, arm, utm_content) VALUES (?, ?, ?, ?, ?)`,
    );
    for (const [arm, ad] of [
      ['year', 'ad_a'],
      ['year', 'ad_a'],
      ['lifetime', 'ad_b'],
    ])
      ev.run(at, 'start_assign', null, arm, ad);
    ev.run(at, 'start_view', 's1', 'year', 'ad_a');
    ev.run(at, 'start_view', 's1', 'year', 'ad_a'); // the same session again
    ev.run(at, 'start_view', 's2', 'year', 'ad_a');
    ev.run(at, 'start_view', 's3', 'lifetime', 'ad_b');
    ev.run(at, 'start_view', 's4', 'founding', null);
    ev.run(at, 'start_checkout', 's1', 'year', 'ad_a');
    ev.run(at, 'start_checkout', 's3', 'lifetime', 'ad_b');
    const buy = db.prepare(
      `INSERT INTO offer_purchases (session_id, at, arm, plan, utm_content, amount_cents, currency, refunded)
       VALUES (?, ?, ?, ?, ?, ?, 'usd', ?)`,
    );
    buy.run('cs_1', at, 'year', 'year', 'ad_a', 1999, 0);
    buy.run('cs_2', at, 'lifetime', 'lifetime', 'ad_b', 5900, 0);
    buy.run('cs_3', at, 'lifetime', 'lifetime', 'ad_b', 5900, 1); // refunded
  }

  it('reports views, checkouts, purchases and revenue by page and by ad', () => {
    const { db } = adminSetup();
    const today = dayKey(new Date());
    offerData(db, `${today}T10:00:00.000Z`);
    const { offer } = landingReport(db, '7d', 'all', today);
    expect(offer.arms).toEqual([
      { key: 'year', assigned: 2, views: 2, checkouts: 1, purchases: 1, revenueCents: 1999 },
      { key: 'lifetime', assigned: 1, views: 1, checkouts: 1, purchases: 1, revenueCents: 5900 },
      { key: 'founding', assigned: 0, views: 1, checkouts: 0, purchases: 0, revenueCents: 0 },
    ]);
    expect(offer.ads).toEqual([
      { key: 'ad_a', assigned: 2, views: 2, checkouts: 1, purchases: 1, revenueCents: 1999 },
      { key: 'ad_b', assigned: 1, views: 1, checkouts: 1, purchases: 1, revenueCents: 5900 },
      { key: '', assigned: 0, views: 1, checkouts: 0, purchases: 0, revenueCents: 0 },
    ]);
  });

  it('shows the funnel on the landing screen', async () => {
    const { db, as } = adminSetup();
    offerData(db, `${dayKey(new Date())}T10:00:00.000Z`);
    const html = await (await (await as('correct horse battery')).get('/admin/landing?range=7d')).text();
    expect(html).toContain('Founding offer by page');
    expect(html).toContain('Founding offer by ad');
    expect(html).toContain('$59.00');
    expect(html).toContain('ad_b');
  });
});
