import { Hono } from 'hono';

import { requireScreen, type AdminEnv } from '../auth';
import {
  addDays,
  aggregateLanding,
  dayKey,
  landingReport,
  parseRange,
  type Device,
  type LandingReport,
  type OfferFunnel,
} from '../landing-stats';
import { render, type AdminDeps } from '../page';
import { C, Card, money, num, PageHeader, pct, Segments, Stat } from '../ui';

const STORE_LABEL = { ios: 'App Store', android: 'Google Play', other: 'Other CTA' } as const;
const STORE_COLOR = { ios: '#2a78d6', android: '#eb6834', other: '#8f8f88' } as const;
const SOURCE_COLOR: Record<string, string> = {
  TikTok: '#2a78d6',
  Instagram: '#eb6834',
  'Organic search': '#1baf7a',
  Direct: '#eda100',
  Pinterest: '#e87ba4',
  Referral: '#8f8f88',
};
const PLACEMENT_LABEL: Record<string, string> = {
  header: 'Header',
  menu: 'Phone menu',
  hero: 'Hero',
  pricing: 'Pricing',
  statement: 'Statement',
  cta: 'Get the app',
  footer: 'Footer',
};

const ARM_LABEL: Record<string, string> = { year: 'Year', lifetime: 'Lifetime', founding: 'Founding (all plans)' };

const p1 = (x: number | null) => (x === null ? '—' : `${(x * 100).toFixed(1)}%`);
const p0 = (x: number) => `${Math.round(x * 100)}%`;
const shortDay = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Landing analytics (A1): traffic, scroll depth and store clicks from the landing's own events. */
export function landingRoutes({ db }: AdminDeps) {
  const r = new Hono<AdminEnv>();
  r.use('/admin/landing', requireScreen('landing'));
  r.use('/admin/landing/*', requireScreen('landing'));
  r.use('/admin/v1/analytics/landing', requireScreen('landing'));

  /** Today's numbers are an hour behind at most; bring today and yesterday up to date on open. */
  const fresh = () => {
    const today = dayKey(new Date());
    aggregateLanding(db, addDays(today, -1), today);
  };

  r.get('/admin/v1/analytics/landing', (c) => {
    fresh();
    const device = (c.req.query('device') ?? 'all') as Device;
    return c.json({ ok: true, ...landingReport(db, parseRange(c.req.query('range')), device) });
  });

  r.get('/admin/landing/export.csv', (c) => {
    fresh();
    const rep = landingReport(db, parseRange(c.req.query('range')));
    const lines = ['day,visitors,store_clicks', ...rep.days.map((d) => `${d.day},${d.visitors},${d.clicks}`)];
    return c.body(lines.join('\n'), 200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="landing-${rep.from}-${rep.to}.csv"`,
    });
  });

  r.get('/admin/landing', (c) => {
    fresh();
    const range = parseRange(c.req.query('range'));
    const deviceQ = c.req.query('device');
    const device: Device = deviceQ === 'mobile' || deviceQ === 'desktop' || deviceQ === 'tablet' ? deviceQ : 'all';
    const rep = landingReport(db, range, device);
    const link = (q: Record<string, string>) => {
      const u = new URLSearchParams({ range, device, ...q });
      return `/admin/landing?${u}`;
    };
    return render(
      c,
      db,
      'landing',
      'Landing analytics',
      <>
        <PageHeader
          title="Landing"
          italic="analytics"
          sub={`dinnershelf.com · all traffic · ${shortDay(rep.from)} – ${shortDay(rep.to)} · times in UTC`}
          actions={
            <>
              <Segments
                label="Date range"
                items={[
                  { label: 'Last 7 days', href: link({ range: '7d' }), on: range === '7d' },
                  { label: '30 days', href: link({ range: '30d' }), on: range === '30d' },
                  { label: '90 days', href: link({ range: '90d' }), on: range === '90d' },
                ]}
              />
              <a class="btn" href={`/admin/landing/export.csv?range=${range}`}>
                Export CSV
              </a>
            </>
          }
        />
        <Tiles rep={rep} />
        <div class="row">
          <Card title="Visitors per day" aside="Hover for daily numbers" style="flex: 2 1 560px">
            <VisitorsChart rep={rep} />
          </Card>
          <Card title="Traffic sources" style="flex: 1 1 340px">
            <Sources rep={rep} />
          </Card>
        </div>
        <div class="row">
          <Card title="How far visitors scroll" aside="% of visitors who reached each section" style="flex: 1 1 420px">
            <Segments
              label="Device"
              items={(['all', 'mobile', 'desktop', 'tablet'] as Device[]).map((d) => ({
                label: d === 'all' ? 'All devices' : d.charAt(0).toUpperCase() + d.slice(1),
                href: link({ device: d }),
                on: device === d,
              }))}
            />
            <Scroll rep={rep} />
          </Card>
          <Card title="Store button clicks" aside="CTR = clicks ÷ visitors who saw the button" style="flex: 1 1 520px">
            <Buttons rep={rep} />
          </Card>
        </div>
        {rep.offer.arms.some((a) => a.assigned || a.views || a.purchases) ? (
          <div class="row">
            <Card title="Founding offer by page" aside="Conversion = purchases ÷ page views" style="flex: 1 1 520px">
              <OfferTable rows={rep.offer.arms} label="Page" name={(k) => ARM_LABEL[k] ?? k} />
            </Card>
            <Card title="Founding offer by ad" aside="utm_content of the ad" style="flex: 1 1 520px">
              <OfferTable rows={rep.offer.ads} label="Ad" name={(k) => k || '(none)'} />
            </Card>
          </div>
        ) : null}
        {rep.faq.length > 0 ? (
          <Card title="FAQ opened" aside="Which questions people read">
            <table class="t">
              <thead>
                <tr>
                  <th>Question</th>
                  <th class="num">Opens</th>
                </tr>
              </thead>
              <tbody>
                {rep.faq.slice(0, 15).map((f) => (
                  <tr>
                    <td>{f.question}</td>
                    <td class="num">{num(f.opens)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ) : null}
      </>,
    );
  });

  return r;
}

function Tiles({ rep }: { rep: LandingReport }) {
  const store = rep.storeClicks.ios + rep.storeClicks.android;
  const change = rep.previousVisitors
    ? `${rep.visitors >= rep.previousVisitors ? '+' : ''}${(((rep.visitors - rep.previousVisitors) / rep.previousVisitors) * 100).toFixed(1)}% vs previous period`
    : 'no earlier data';
  return (
    <div class="row">
      <Stat label="Visitors" value={num(rep.visitors)} note={`${num(rep.uniqueVisitors)} unique · ${change}`} />
      <Stat
        label="Store clicks"
        value={num(store)}
        note={rep.storeCtr === null ? 'no visits yet' : `${p1(rep.storeCtr)} of visitors clicked a store button`}
      />
      <Stat
        label="App Store · Google Play"
        value={store ? `${p0(rep.storeClicks.ios / store)} · ${p0(rep.storeClicks.android / store)}` : '—'}
        note="share of store clicks"
      />
      <Stat
        label="Median scroll depth"
        value={rep.medianReach ?? '—'}
        note={rep.medianReach ? `half the visitors reach ${rep.medianReach}` : 'no section views yet'}
      />
    </div>
  );
}

/** Line of visitors per day; each day has a native tooltip with its numbers. */
function VisitorsChart({ rep }: { rep: LandingReport }) {
  const W = 720;
  const H = 220;
  const n = rep.days.length;
  const max = Math.max(1, ...rep.days.map((d) => d.visitors));
  const step = max <= 10 ? 5 : max <= 100 ? 25 : max <= 1000 ? 250 : 500;
  const yMax = Math.ceil(max / step) * step;
  const x = (i: number) => (n === 1 ? 0 : (i * W) / (n - 1));
  const y = (v: number) => H - (v / yMax) * H;
  const line = rep.days.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(d.visitors).toFixed(1)}`).join(' ');
  const area = `${line} L${W} ${H} L0 ${H} Z`;
  const ticks = [0, 1, 2, 3, 4].map((k) => Math.round((yMax * k) / 4));
  const xLabels = [0, Math.floor((n - 1) / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i);
  if (rep.visitors === 0)
    return <div class="empty">No visits in this period yet. Events arrive from the landing page.</div>;
  return (
    <div style="position: relative; height: 260px; padding-left: 44px">
      {ticks.map((t) => (
        <span
          style={`position: absolute; left: 44px; right: 0; top: ${y(t)}px; height: 1px; background: ${t === 0 ? '#D8D7D2' : '#F2F2EF'}; display: block`}
        >
          <span style="position: absolute; left: -44px; top: -8px; width: 38px; text-align: right; font-size: 11px; color: #666660; font-variant-numeric: tabular-nums">
            {num(t)}
          </span>
        </span>
      ))}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Visitors per day, ${shortDay(rep.from)} to ${shortDay(rep.to)}, peak ${num(max)}`}
        style={`position: absolute; left: 44px; top: 0; width: calc(100% - 44px); height: ${H}px; overflow: visible`}
      >
        <path d={area} fill={C.accent} fill-opacity="0.08" stroke="none"></path>
        <path
          d={line}
          fill="none"
          stroke={C.accent}
          stroke-width="2"
          stroke-linejoin="round"
          stroke-linecap="round"
          vector-effect="non-scaling-stroke"
        ></path>
        {rep.days.map((d, i) => (
          <rect x={Math.max(0, x(i) - W / n / 2)} y="0" width={W / n} height={H} fill="transparent">
            <title>{`${shortDay(d.day)}: ${num(d.visitors)} visitors · ${num(d.clicks)} store clicks`}</title>
          </rect>
        ))}
      </svg>
      <div
        style={`position: absolute; left: 44px; right: 0; top: ${H + 12}px; display: flex; justify-content: space-between; font-size: 12px; color: #666660`}
      >
        {xLabels.map((i) => (
          <span>{shortDay(rep.days[i].day)}</span>
        ))}
      </div>
    </div>
  );
}

function Sources({ rep }: { rep: LandingReport }) {
  if (rep.sources.length === 0) return <div class="empty">No traffic yet.</div>;
  return (
    <>
      <div aria-hidden="true" style="display: flex; height: 10px; border-radius: 5px; overflow: hidden; gap: 2px">
        {rep.sources.map((s) => (
          <span style={`flex: ${s.share}; background: ${SOURCE_COLOR[s.name] ?? C.muted}`}></span>
        ))}
      </div>
      <table class="t">
        <thead>
          <tr>
            <th>Source</th>
            <th class="num">Share</th>
            <th class="num">Visits</th>
            <th class="num">Store CTR</th>
          </tr>
        </thead>
        <tbody>
          {rep.sources.map((s) => (
            <tr>
              <td>
                <span style="display: inline-flex; align-items: center; gap: 8px">
                  <span
                    style={`width: 8px; height: 8px; border-radius: 4px; background: ${SOURCE_COLOR[s.name] ?? C.muted}`}
                  ></span>
                  {s.name}
                </span>
              </td>
              <td class="num">{p0(s.share)}</td>
              <td class="num">{num(s.sessions)}</td>
              <td class="num">{p1(s.ctr)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style="display: flex; flex-wrap: wrap; gap: 16px; font-size: 13px; color: #666660">
        {rep.devices.map((d) => (
          <span>
            {d.name.charAt(0).toUpperCase() + d.name.slice(1)} <strong style="color: #111111">{p0(d.share)}</strong>
          </span>
        ))}
      </div>
    </>
  );
}

function Scroll({ rep }: { rep: LandingReport }) {
  if (rep.sessions === 0) return <div class="empty">No section views yet.</div>;
  return (
    <>
      <div style="display: flex; flex-direction: column; gap: 8px">
        {rep.scroll.map((s) => (
          <div style="display: grid; grid-template-columns: 130px 1fr 48px; align-items: center; gap: 10px; font-size: 13px">
            <span>{s.label}</span>
            <span style="height: 10px; border-radius: 5px; background: #F2F2EF; overflow: hidden; display: block">
              <span
                style={`display: block; height: 10px; width: ${(s.share * 100).toFixed(1)}%; background: #111111`}
              ></span>
            </span>
            <span class="num">{p0(s.share)}</span>
          </div>
        ))}
      </div>
      {rep.biggestDrop ? (
        <p style="margin: 0; font-size: 13px; color: #666660">
          Biggest drop: {rep.biggestDrop.from} → {rep.biggestDrop.to} (−{rep.biggestDrop.points} pts).
        </p>
      ) : null}
    </>
  );
}

function Buttons({ rep }: { rep: LandingReport }) {
  if (rep.buttons.length === 0) return <div class="empty">No button clicks yet.</div>;
  const top = Math.max(...rep.buttons.map((b) => b.clicks));
  return (
    <table class="t">
      <thead>
        <tr>
          <th>Button</th>
          <th>Where</th>
          <th class="num">Clicks</th>
          <th class="num">CTR</th>
          <th>Share of clicks</th>
        </tr>
      </thead>
      <tbody>
        {rep.buttons.map((b) => (
          <tr>
            <td>
              <span style="display: inline-flex; align-items: center; gap: 8px">
                <span style={`width: 8px; height: 8px; border-radius: 4px; background: ${STORE_COLOR[b.store]}`}></span>
                {STORE_LABEL[b.store]}
              </span>
            </td>
            <td>{PLACEMENT_LABEL[b.placement] ?? b.placement}</td>
            <td class="num">{num(b.clicks)}</td>
            <td class="num">{p1(b.ctr)}</td>
            <td style="min-width: 120px">
              <span style="height: 8px; border-radius: 4px; background: #F2F2EF; display: block; overflow: hidden">
                <span
                  style={`display: block; height: 8px; width: ${((b.clicks / top) * 100).toFixed(1)}%; background: ${STORE_COLOR[b.store]}`}
                ></span>
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function OfferTable({ rows, label, name }: { rows: OfferFunnel[]; label: string; name: (key: string) => string }) {
  if (rows.length === 0) return <div class="empty">No visits yet.</div>;
  return (
    <table class="t">
      <thead>
        <tr>
          <th>{label}</th>
          <th class="num">Ad clicks</th>
          <th class="num">Views</th>
          <th class="num">Checkouts</th>
          <th class="num">Purchases</th>
          <th class="num">Conversion</th>
          <th class="num">Revenue</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr>
            <td>{name(r.key)}</td>
            <td class="num">{num(r.assigned)}</td>
            <td class="num">{num(r.views)}</td>
            <td class="num">{num(r.checkouts)}</td>
            <td class="num">{num(r.purchases)}</td>
            <td class="num">{pct(r.purchases, r.views)}</td>
            <td class="num">{money(r.revenueCents)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
