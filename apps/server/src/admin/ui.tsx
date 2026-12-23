/**
 * The admin's look, shared by every screen: shell (side menu, admin card), page header, cards,
 * stats, pills, buttons and table styles, with the tokens of the "Admin panel — Dinner Shelf"
 * designs on the canvas. Pages are server-rendered with Hono JSX; small interactions use plain
 * <form> posts and, where needed, a few lines of inline script.
 */
import type { Child, FC, PropsWithChildren } from 'hono/jsx';

import { can, type Admin, type Screen } from './auth';

export const C = {
  ink: '#111111',
  muted: '#666660',
  body: '#3A3A37',
  line: '#EDEDEA',
  border: '#E0E0DC',
  borderSoft: '#E6E6E3',
  surface: '#F4F4F2',
  side: '#FAFAF8',
  accent: '#9C4126',
  sand: '#D8B79A',
  good: '#2F6B3F',
  goodBg: '#E8F1EA',
  warn: '#8A5A00',
  warnBg: '#FBF1DC',
  bad: '#9C2B26',
  badBg: '#F8E5E3',
};

const NAV: { group: string; items: { screen: Screen; href: string; label: string; icon: string }[] }[] = [
  {
    group: 'Growth',
    items: [
      {
        screen: 'landing',
        href: '/admin/landing',
        label: 'Landing analytics',
        icon: 'M4 19V5M4 19h16M8 15l3-4 3 2 5-6',
      },
      {
        screen: 'users',
        href: '/admin/users',
        label: 'Users & revenue',
        icon: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.5 3.5 0 0 1 0 7M21 20c0-2.6-1.6-4.9-4-5.7',
      },
      {
        screen: 'testers',
        href: '/admin/testers',
        label: 'Android testers',
        icon: 'M8.5 3h7A1.5 1.5 0 0 1 17 4.5v15a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 19.5v-15A1.5 1.5 0 0 1 8.5 3zM11 18h2',
      },
    ],
  },
  {
    group: 'Content',
    items: [
      {
        screen: 'recipes',
        href: '/admin/recipes',
        label: 'Recipes',
        icon: 'M4 5.5A1.5 1.5 0 0 1 5.5 4H19v14H5.5A1.5 1.5 0 0 0 4 19.5zM4 19.5A1.5 1.5 0 0 0 5.5 21H19v-3',
      },
      { screen: 'import', href: '/admin/import', label: 'Discover import', icon: 'M12 4v11M7 10l5 5 5-5M5 20h14' },
      {
        screen: 'collections',
        href: '/admin/collections',
        label: 'Collections & ranking',
        icon: 'M4 6h16M4 12h10M4 18h6M18 14v6M15 17h6',
      },
    ],
  },
  {
    group: 'Trust',
    items: [
      {
        screen: 'claims',
        href: '/admin/claims',
        label: 'Creator claims',
        icon: 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z',
      },
      {
        screen: 'inbox',
        href: '/admin/inbox',
        label: 'Inbox',
        icon: 'M3 7.5A1.5 1.5 0 0 1 4.5 6h15A1.5 1.5 0 0 1 21 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 16.5zM3.5 7l8.5 6 8.5-6',
      },
    ],
  },
];

const ROLE_LABEL = { owner: 'Owner', editor: 'Editor', support: 'Support', analyst: 'Analyst' } as const;

export const Icon: FC<{ d: string; size?: number }> = ({ d, size = 17 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d={d}></path>
  </svg>
);

/** Whole page: head, side menu and the screen. `badges` puts counts on menu items (open claims). */
export const Layout: FC<
  PropsWithChildren<{
    title: string;
    admin: Admin;
    current: Screen;
    env?: string;
    badges?: Partial<Record<Screen, number>>;
  }>
> = ({ title, admin, current, env = process.env.DS_ENV ?? 'Production', badges = {}, children }) => (
  <html lang="en">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="robots" content="noindex" />
      <title>{`${title} · Dinner Shelf admin`}</title>
      <link rel="icon" href="/admin/static/logo.svg" type="image/svg+xml" />
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link
        href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital,opsz,wght@0,6..96,500;1,6..96,500&family=Jost:wght@400;500;600&display=swap"
        rel="stylesheet"
      />
      <style>{BASE_CSS}</style>
    </head>
    <body>
      <div class="shell">
        <aside class="side">
          <a href="/admin" class="brand" aria-label="Dinner Shelf admin home">
            <img src="/admin/static/logo.svg" alt="" width="40" height="25" />
            <span class="display" style="font-size: 21px">
              <span style="font-style: italic">Dinner</span> Shelf
            </span>
            <span class="adminTag">ADMIN</span>
          </a>
          <nav aria-label="Admin" class="nav">
            {NAV.map((g) => {
              const items = g.items.filter((i) => can(admin, i.screen));
              if (items.length === 0) return null;
              return (
                <div class="navGroup">
                  <span class="eyebrow" style="padding: 0 10px 6px">
                    {g.group}
                  </span>
                  {items.map((i) => (
                    <a
                      href={i.href}
                      class={i.screen === current ? 'navItem on' : 'navItem'}
                      aria-current={i.screen === current ? 'page' : undefined}
                    >
                      <Icon d={i.icon} />
                      <span style="flex: 1">{i.label}</span>
                      {badges[i.screen] ? <span class="navBadge">{badges[i.screen]}</span> : null}
                    </a>
                  ))}
                </div>
              );
            })}
          </nav>
          <div class="me">
            <span class="meAvatar">{admin.name.charAt(0).toUpperCase()}</span>
            <span style="display: flex; flex-direction: column; line-height: 1.25; flex: 1; min-width: 0">
              <span style="font-size: 13px; font-weight: 600">{admin.name}</span>
              <span style="font-size: 12px; color: #666660">
                {ROLE_LABEL[admin.role]} · {env}
              </span>
            </span>
            <form method="post" action="/admin/logout">
              <button class="linkBtn" type="submit" style="font-size: 12px">
                Sign out
              </button>
            </form>
          </div>
        </aside>
        <main class="main">{children}</main>
      </div>
    </body>
  </html>
);

/** "Landing *analytics*": the words after `italic` are set in italic, as on the designs. */
export const PageHeader: FC<{ title: string; italic?: string; sub?: Child; actions?: Child }> = ({
  title,
  italic,
  sub,
  actions,
}) => (
  <header class="pageHead">
    <div style="display: flex; flex-direction: column; gap: 4px">
      <h1 class="display h1">
        {title}
        {italic ? (
          <>
            {' '}
            <span style="font-style: italic">{italic}</span>
          </>
        ) : null}
      </h1>
      {sub ? <span style="font-size: 14px; color: #666660">{sub}</span> : null}
    </div>
    {actions ? <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px">{actions}</div> : null}
  </header>
);

export const Card: FC<PropsWithChildren<{ title?: Child; aside?: Child; style?: string }>> = ({
  title,
  aside,
  style = '',
  children,
}) => (
  <section class="card" style={style}>
    {title || aside ? (
      <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px">
        {title ? <h2 style="margin: 0; font-size: 17px; font-weight: 600">{title}</h2> : <span></span>}
        {aside ? <span style="font-size: 13px; color: #666660">{aside}</span> : null}
      </div>
    ) : null}
    {children}
  </section>
);

export const Stat: FC<{ label: string; value: Child; note?: Child }> = ({ label, value, note }) => (
  <div class="stat">
    <span class="eyebrow" style="letter-spacing: 0.08em">
      {label}
    </span>
    <span class="display" style="font-size: 34px; line-height: 1.05; font-variant-numeric: tabular-nums">
      {value}
    </span>
    {note ? <span style="font-size: 13px; color: #666660">{note}</span> : null}
  </div>
);

const PILL_TONE: Record<string, [string, string]> = {
  live: [C.good, C.goodBg],
  active: [C.good, C.goodBg],
  resolved: [C.good, C.goodBg],
  verified: [C.good, C.goodBg],
  done: [C.good, C.goodBg],
  needs_review: [C.warn, C.warnBg],
  in_review: [C.warn, C.warnBg],
  pending: [C.warn, C.warnBg],
  trial: [C.warn, C.warnBg],
  trialing: [C.warn, C.warnBg],
  scheduled: [C.warn, C.warnBg],
  running: [C.warn, C.warnBg],
  parsing: [C.warn, C.warnBg],
  queued: [C.warn, C.warnBg],
  failed: [C.bad, C.badBg],
  removed: [C.bad, C.badBg],
  new: [C.bad, C.badBg],
  refunded: [C.bad, C.badBg],
  unverified: [C.bad, C.badBg],
  open: [C.good, C.goodBg],
  archived: [C.muted, C.surface],
  spam: [C.bad, C.badBg],
};

/** Status pill: green for live/done, amber for in-between, red for failed/new; grey otherwise. */
export const Pill: FC<{ status: string; label?: string }> = ({ status, label }) => {
  const [fg, bg] = PILL_TONE[status] ?? [C.muted, C.surface];
  return (
    <span class="pill" style={`color: ${fg}; background: ${bg}`}>
      {label ?? status.replace(/_/g, ' ')}
    </span>
  );
};

/** Segmented links (7d / 30d / 90d, status filters): the current one filled. */
export const Segments: FC<{ items: { label: string; href: string; on: boolean }[]; label: string }> = ({
  items,
  label,
}) => (
  <div role="radiogroup" aria-label={label} class="segments">
    {items.map((i) => (
      <a role="radio" aria-checked={i.on ? 'true' : 'false'} href={i.href} class={i.on ? 'seg on' : 'seg'}>
        {i.label}
      </a>
    ))}
  </div>
);

/** A one-button form: POSTs to `action`; `confirm` asks first (irreversible actions). */
export const ActionButton: FC<{
  action: string;
  label: string;
  tone?: 'primary' | 'secondary' | 'danger';
  confirm?: string;
  fields?: Record<string, string>;
}> = ({ action, label, tone = 'secondary', confirm, fields = {} }) => (
  <form
    method="post"
    action={action}
    style="display: inline"
    onsubmit={confirm ? `return confirm(${JSON.stringify(confirm)})` : undefined}
  >
    {Object.entries(fields).map(([k, v]) => (
      <input type="hidden" name={k} value={v} />
    ))}
    <button type="submit" class={`btn ${tone}`}>
      {label}
    </button>
  </form>
);

export const num = (n: number) => Math.round(n).toLocaleString('en-US');
/** Like money, for charges Apple made in another currency: "12.99 EUR". */
export const moneyIn = (cents: number, currency: string) =>
  currency === 'usd' ? money(cents) : `${(cents / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${currency.toUpperCase()}`;

export const money = (cents: number) =>
  `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    : '—';
export const dateTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'UTC',
      })
    : '—';
export const pct = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '—');

const BASE_CSS = `
*{box-sizing:border-box}
body{margin:0;background:#FFFFFF;font-family:Jost,system-ui,sans-serif;color:#111111}
a{color:#111111}a:hover{color:#9C4126}
.display{font-family:'Bodoni Moda',serif;font-weight:500}
.h1{margin:0;font-size:clamp(30px,3vw,40px);line-height:1;letter-spacing:-0.02em}
.eyebrow{font-size:11px;font-weight:600;letter-spacing:0.18em;text-transform:uppercase;color:#666660}
.shell{min-height:100vh;display:flex;flex-wrap:wrap;align-items:stretch}
.side{flex:1 1 236px;max-width:280px;padding:22px 16px;border-right:1px solid #EDEDEA;background:#FAFAF8;display:flex;flex-direction:column;gap:24px}
.brand{display:flex;align-items:center;gap:10px;text-decoration:none}
.adminTag{height:22px;padding:0 8px;border-radius:11px;background:#111111;color:#FFFFFF;font-size:10px;font-weight:600;letter-spacing:0.12em;display:flex;align-items:center}
.nav{display:flex;flex-direction:column;gap:18px}
.navGroup{display:flex;flex-direction:column;gap:2px}
.navItem{height:40px;padding:0 12px;border-radius:12px;color:#111111;font-size:14px;font-weight:500;text-decoration:none;display:flex;align-items:center;gap:10px}
.navItem:hover{background:#F0F0ED;color:#111111}
.navItem.on{background:#111111;color:#FFFFFF}
.navBadge{min-width:20px;height:20px;padding:0 6px;border-radius:10px;background:#9C4126;color:#FFFFFF;font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center}
.navItem.on .navBadge{background:#FFFFFF;color:#111111}
.me{margin-top:auto;padding:12px;border-radius:14px;border:1px solid #EDEDEA;background:#FFFFFF;display:flex;align-items:center;gap:10px}
.meAvatar{width:32px;height:32px;border-radius:16px;background:#D8B79A;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:600}
.main{flex:999 1 640px;min-width:0;padding:28px clamp(16px,3vw,36px) 48px;display:flex;flex-direction:column;gap:22px}
.pageHead{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:16px}
.row{display:flex;flex-wrap:wrap;gap:12px}
.card{flex:1 1 320px;min-width:0;padding:20px 22px;border-radius:22px;border:1px solid #EDEDEA;display:flex;flex-direction:column;gap:16px}
.stat{flex:1 1 200px;padding:18px 20px;border-radius:20px;border:1px solid #EDEDEA;display:flex;flex-direction:column;gap:6px}
.pill{height:24px;padding:0 10px;border-radius:12px;font-size:12px;font-weight:600;display:inline-flex;align-items:center;white-space:nowrap;text-transform:capitalize}
.segments{display:flex;gap:2px;padding:3px;border-radius:19px;border:1px solid #E6E6E3}
.seg{height:30px;padding:0 12px;border-radius:15px;font-size:13px;font-weight:500;color:#666660;text-decoration:none;display:flex;align-items:center}
.seg.on{background:#111111;color:#FFFFFF}
.btn{height:38px;padding:0 14px;border-radius:19px;border:1px solid #E0E0DC;background:#FFFFFF;font:inherit;font-size:13px;font-weight:500;color:#111111;cursor:pointer;display:inline-flex;align-items:center;gap:6px;text-decoration:none}
.btn.primary{background:#111111;border-color:#111111;color:#FFFFFF}
.btn.danger{background:#FFFFFF;border-color:#9C2B26;color:#9C2B26}
.btn:disabled{opacity:.45;cursor:default}
.linkBtn{border:0;background:none;padding:0;font:inherit;color:#666660;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.input{height:40px;padding:0 14px;border-radius:20px;border:1px solid #E0E0DC;background:#FFFFFF;font:inherit;font-size:14px;color:#111111;outline:0}
.input:focus{border-color:#111111}
textarea.input{height:auto;min-height:90px;padding:10px 14px;border-radius:14px;line-height:1.5}
table.t{width:100%;border-collapse:collapse;font-size:14px}
table.t th{text-align:left;font-size:11px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#666660;padding:0 10px 10px;border-bottom:1px solid #EDEDEA;white-space:nowrap}
table.t td{padding:11px 10px;border-bottom:1px solid #EDEDEA;vertical-align:middle}
table.t tr.on td{background:#FAFAF8}
table.t a{text-decoration:none}
.num{font-variant-numeric:tabular-nums;text-align:right}
.muted{color:#666660}
.empty{padding:28px;border-radius:18px;border:1px dashed #E0E0DC;color:#666660;text-align:center;font-size:14px}
.flash{padding:12px 16px;border-radius:14px;background:#E8F1EA;color:#2F6B3F;font-size:14px}
.flash.bad{background:#F8E5E3;color:#9C2B26}
@media (max-width: 760px){.side{max-width:none;flex-basis:100%}}
`;
