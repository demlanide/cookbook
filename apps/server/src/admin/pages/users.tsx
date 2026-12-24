import { Hono } from 'hono';

import { deleteUser } from '../../auth';
import { cancelForDeletedUser } from '../../routes/billing';
import { deleteUserFiles } from '../../sync';
import { audit } from '../audit';
import { can, requireScreen, type Admin, type AdminEnv } from '../auth';
import { parseRange, type Range } from '../landing-stats';
import { back, flash, render, type AdminDeps } from '../page';
import { ActionButton, C, Card, day, dateTime, money, moneyIn, num, PageHeader, Pill, Segments, Stat } from '../ui';
import {
  FREE_LIMIT,
  funnelReport,
  getUser,
  grantPremium,
  listTransactions,
  listUsers,
  maskEmail,
  planCounts,
  setTester,
  shortId,
  type Funnel,
  type PlanName,
  type Transaction,
  type UserRow,
} from '../users-stats';

const PLAN_LABEL: Record<PlanName, string> = { free: 'Free', trial: 'Trial', premium: 'Premium' };
const KIND_LABEL: Record<string, string> = {
  trial_converted: 'Trial converted',
  subscription: 'Subscription',
  renewal: 'Renewal',
  refund: 'Refund',
  lifetime: 'Lifetime',
};
const PER_PAGE = 50;

const parsePlan = (p: string | undefined): PlanName | 'all' =>
  p === 'free' || p === 'trial' || p === 'premium' ? p : 'all';
/** Testers are left out unless the box is ticked. */
const withTesters = (c: { req: { query: (k: string) => string | undefined } }) => c.req.query('testers') === '1';
const ago = (iso: string | null) => {
  if (!iso) return '—';
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 60) return min <= 1 ? 'Just now' : `${min} min ago`;
  if (min < 24 * 60) return `${Math.round(min / 60)} h ago`;
  const d = Math.round(min / 1440);
  return d === 1 ? 'Yesterday' : d < 14 ? `${d} days ago` : day(iso);
};
/** Analysts see numbers, not people: no email addresses (spec, roles). */
const emailFor = (admin: Admin, email: string | null, full: boolean) =>
  admin.role === 'analyst' ? 'hidden' : full ? (email ?? '—') : maskEmail(email);

/** Users & revenue (A2): accounts, plans, the funnel to paid and Stripe payments. */
export function usersRoutes({ db, stripe, dataDir }: AdminDeps) {
  const r = new Hono<AdminEnv>();
  for (const p of [
    '/admin/users',
    '/admin/users/*',
    '/admin/v1/users',
    '/admin/v1/users/*',
    '/admin/v1/analytics/funnel',
    '/admin/v1/transactions',
  ])
    r.use(p, requireScreen('users'));
  r.on(['POST', 'DELETE'], ['/admin/users/*', '/admin/v1/users/*'], requireScreen('users', 'edit'));

  const removeAccount = async (admin: Admin, id: string) => {
    const user = getUser(db, id);
    if (!user) return false;
    try {
      await cancelForDeletedUser(db, stripe, id);
    } catch (err) {
      console.error('admin delete: Stripe cancel failed', err);
    }
    deleteUser(db, id);
    deleteUserFiles(dataDir, id);
    audit(db, admin, 'user.delete', { type: 'user', id }, { email: user.email, plan: user.plan }, null);
    return true;
  };
  const grant = (admin: Admin, id: string) => {
    const before = getUser(db, id);
    const res = grantPremium(db, id);
    if (res.ok)
      audit(
        db,
        admin,
        'user.grant_premium',
        { type: 'user', id },
        { plan: before?.plan },
        { plan: 'premium', promo: true },
      );
    return res;
  };
  const publicUser = (admin: Admin, u: UserRow, full: boolean) => ({
    id: u.id,
    shortId: shortId(u.id),
    email: emailFor(admin, u.email, full),
    plan: u.plan,
    promo: !!u.sub?.promo,
    tester: !!u.tester,
    platform: u.platform ?? 'ios',
    recipes: u.recipes,
    aiUsesThisMonth: u.ai_uses,
    signedUpAt: u.created_at,
    lastActiveAt: u.last_active_at,
    ...(full ? { subscription: u.sub, acquisition: u.acquisition } : {}),
  });

  // ---------- JSON (/admin/v1) ----------
  r.get('/admin/v1/analytics/funnel', (c) =>
    c.json({ ok: true, ...funnelReport(db, parseRange(c.req.query('range')), withTesters(c)) }),
  );
  r.get('/admin/v1/users', (c) => {
    const { users, total } = listUsers(db, {
      q: c.req.query('q'),
      plan: parsePlan(c.req.query('plan')),
      testers: withTesters(c),
      offset: Number(c.req.query('offset') ?? 0) || 0,
      limit: PER_PAGE,
    });
    return c.json({ ok: true, total, users: users.map((u) => publicUser(c.get('admin'), u, false)) });
  });
  r.get('/admin/v1/users/:id', (c) => {
    const u = getUser(db, c.req.param('id'));
    if (!u) return c.json({ ok: false, error: 'not_found' }, 404);
    return c.json({
      ok: true,
      user: publicUser(c.get('admin'), u, true),
      transactions: listTransactions(db, { userId: u.id }),
    });
  });
  r.post('/admin/v1/users/:id/grant-premium', (c) => {
    const res = grant(c.get('admin'), c.req.param('id'));
    return c.json(res, res.ok ? 200 : 400);
  });
  r.delete('/admin/v1/users/:id', async (c) =>
    (await removeAccount(c.get('admin'), c.req.param('id')))
      ? c.json({ ok: true })
      : c.json({ ok: false, error: 'not_found' }, 404),
  );
  r.get('/admin/v1/transactions', (c) => {
    const range = parseRange(c.req.query('range'));
    const testers = withTesters(c);
    const { from } = funnelReport(db, range, testers);
    return c.json({ ok: true, transactions: listTransactions(db, { from, testers, limit: 500 }) });
  });

  // ---------- Pages ----------
  r.get('/admin/users/export.csv', (c) => {
    const admin = c.get('admin');
    const { users } = listUsers(db, {
      q: c.req.query('q'),
      plan: parsePlan(c.req.query('plan')),
      testers: withTesters(c),
      limit: 1_000_000,
    });
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const lines = [
      'id,email,plan,platform,recipes,ai_uses_this_month,signed_up,last_active',
      ...users.map((u) =>
        [
          shortId(u.id),
          esc(emailFor(admin, u.email, false)),
          u.plan,
          u.platform ?? 'ios',
          u.recipes,
          u.ai_uses,
          u.created_at,
          u.last_active_at ?? '',
        ].join(','),
      ),
    ];
    return c.body(lines.join('\n'), 200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="dinner-shelf-users.csv"',
    });
  });

  r.get('/admin/users', (c) => {
    const admin = c.get('admin');
    const range = parseRange(c.req.query('range'));
    const plan = parsePlan(c.req.query('plan'));
    const q = c.req.query('q') ?? '';
    const page = Math.max(0, Number(c.req.query('page') ?? 0) || 0);
    const testers = withTesters(c);
    const f = funnelReport(db, range, testers);
    const counts = planCounts(db, testers);
    const { users, total } = listUsers(db, { q, plan, testers, offset: page * PER_PAGE, limit: PER_PAGE });
    const link = (over: Record<string, string>) =>
      `/admin/users?${new URLSearchParams({ range, plan, ...(q ? { q } : {}), ...(testers ? { testers: '1' } : {}), ...over })}`;
    return render(
      c,
      db,
      'users',
      'Users & revenue',
      <>
        <PageHeader
          title="Users &"
          italic="revenue"
          sub={`Last ${range.replace('d', ' days')} · ${day(f.from)} – ${day(f.to)} · Stripe`}
          actions={
            <>
              <form method="get" action="/admin/users" style="display: flex; gap: 8px">
                <input type="hidden" name="range" value={range} />
                <input type="hidden" name="plan" value={plan} />
                {testers ? <input type="hidden" name="testers" value="1" /> : null}
                <input
                  class="input"
                  type="search"
                  name="q"
                  value={q}
                  placeholder="Search email or ID"
                  aria-label="Search users"
                />
              </form>
              <Segments
                label="Date range"
                items={(['7d', '30d', '90d'] as Range[]).map((x) => ({
                  label: x === '7d' ? 'Last 7 days' : x.replace('d', ' days'),
                  href: link({ range: x }),
                  on: range === x,
                }))}
              />
              <a class="btn" href={`/admin/users/export.csv?plan=${plan}${q ? `&q=${encodeURIComponent(q)}` : ''}${testers ? '&testers=1' : ''}`}>
                Export CSV
              </a>
            </>
          }
        />
        {flash(c)}
        <Tiles f={f} />
        <div class="row">
          <Card
            title="Conversion funnel"
            aside={`Landing store click → paid, last ${range.replace('d', ' days')}`}
            style="flex: 1 1 460px"
          >
            <FunnelBars f={f} />
          </Card>
          <Card title="New paid subscriptions per week" aside="Stripe and Apple" style="flex: 1 1 460px">
            <Weeks f={f} />
            <div style="display: flex; flex-wrap: wrap; gap: 18px; font-size: 13px; color: #666660">
              <span>
                Gross, {range.replace('d', ' days')}{' '}
                <strong style="color: #111111">{money(f.revenue.grossCents)}</strong>
              </span>
              <span>
                Refunds{' '}
                <strong style="color: #111111">
                  {f.revenue.refunds} · {money(f.revenue.refundCents)}
                </strong>
              </span>
              <span>
                Stripe fees (est.) <strong style="color: #111111">{money(f.revenue.feeCents)}</strong>
              </span>
              <span>
                Proceeds <strong style="color: #111111">{money(f.revenue.proceedsCents)}</strong>
              </span>
              {f.revenue.local.length > 0 && (
                <span>
                  App Store, before Apple’s cut{' '}
                  <strong style="color: #111111">
                    {f.revenue.local.map((l) => moneyIn(l.cents, l.currency)).join(' · ')}
                  </strong>
                </span>
              )}
              <span>
                MRR <strong style="color: #111111">{money(f.mrrCents)}</strong>
              </span>
            </div>
          </Card>
        </div>
        <Card
          title={
            <span style="display: flex; flex-wrap: wrap; align-items: center; gap: 12px">
              Users
              <Segments
                label="Plan"
                items={(['all', 'free', 'trial', 'premium'] as const).map((p) => ({
                  label: `${p === 'all' ? 'All' : PLAN_LABEL[p]} · ${num(counts[p])}`,
                  href: link({ plan: p, page: '0' }),
                  on: plan === p,
                }))}
              />
              <form method="get" action="/admin/users" style="font-size: 14px; font-weight: 400">
                <input type="hidden" name="range" value={range} />
                <input type="hidden" name="plan" value={plan} />
                {q ? <input type="hidden" name="q" value={q} /> : null}
                <label style="display: flex; align-items: center; gap: 6px; cursor: pointer">
                  <input type="checkbox" name="testers" value="1" checked={testers} onchange="this.form.submit()" />
                  Include testers
                </label>
              </form>
            </span>
          }
        >
          {users.length === 0 ? (
            <div class="empty">{q ? `No users match “${q}”.` : 'No users yet.'}</div>
          ) : (
            <div style="overflow-x: auto">
              <table class="t">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Plan</th>
                    <th>Platform</th>
                    <th class="num">Recipes</th>
                    <th class="num">AI uses / mo</th>
                    <th>Signed up</th>
                    <th>Last active</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr>
                      <td>
                        <a href={`/admin/users/${u.id}`} style="display: flex; flex-direction: column">
                          <span style="font-weight: 600">{shortId(u.id)}</span>
                          <span class="muted" style="font-size: 13px">
                            {emailFor(admin, u.email, false)}
                          </span>
                        </a>
                      </td>
                      <td>
                        <PlanPill u={u} /> {u.tester ? <span class="pill">Tester</span> : null}
                      </td>
                      <td>{u.platform === 'android' ? 'Android' : 'iOS'}</td>
                      <td class="num">{num(u.recipes)}</td>
                      <td class="num">{u.plan === 'free' ? `${u.ai_uses} / ${FREE_LIMIT}` : num(u.ai_uses)}</td>
                      <td>{day(u.created_at)}</td>
                      <td>{ago(u.last_active_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div style="display: flex; justify-content: space-between; align-items: center; font-size: 13px; color: #666660">
            <span>
              Showing {users.length ? page * PER_PAGE + 1 : 0}–{page * PER_PAGE + users.length} of {num(total)} users
              {admin.role === 'analyst' ? ' · emails hidden for your role' : ' · emails are masked'}
            </span>
            <span style="display: flex; gap: 8px">
              {page > 0 ? (
                <a class="btn" href={link({ page: String(page - 1) })}>
                  Previous
                </a>
              ) : null}
              {(page + 1) * PER_PAGE < total ? (
                <a class="btn" href={link({ page: String(page + 1) })}>
                  Next
                </a>
              ) : null}
            </span>
          </div>
        </Card>
        <Card title="Payments" aside="From Stripe and Apple">
          <Payments rows={listTransactions(db, { testers, limit: 50 })} />
        </Card>
      </>,
    );
  });

  r.get('/admin/users/:id', (c) => {
    const admin = c.get('admin');
    const u = getUser(db, c.req.param('id'));
    if (!u) return c.text('No such user', 404);
    const edit = can(admin, 'users', 'edit');
    return render(
      c,
      db,
      'users',
      shortId(u.id),
      <>
        <PageHeader
          title={shortId(u.id)}
          sub={emailFor(admin, u.email, true)}
          actions={
            <a class="btn" href="/admin/users">
              All users
            </a>
          }
        />
        {flash(c)}
        <div class="row">
          <Stat label="Plan" value={PLAN_LABEL[u.plan]} note={planNote(u)} />
          <Stat label="Recipes saved" value={num(u.recipes)} note="in their synced library" />
          <Stat
            label="AI uses this month"
            value={num(u.ai_uses)}
            note={u.plan === 'free' ? `of ${FREE_LIMIT} free` : 'unlimited'}
          />
          <Stat
            label="Signed up"
            value={day(u.created_at)}
            note={`last active ${ago(u.last_active_at).toLowerCase()}`}
          />
        </div>
        {edit ? (
          <Card title="Actions">
            <div style="display: flex; flex-wrap: wrap; gap: 10px">
              {u.plan === 'free' ? (
                <ActionButton
                  action={`/admin/users/${u.id}/grant-premium`}
                  label="Give Premium for a year"
                  tone="primary"
                  confirm="Give this user Premium for a year, free?"
                />
              ) : null}
              <ActionButton
                action={`/admin/users/${u.id}/${u.tester ? 'not-tester' : 'tester'}`}
                label={u.tester ? 'Not a tester' : 'Mark as tester'}
              />
              <ActionButton
                action={`/admin/users/${u.id}/delete`}
                label="Delete account"
                tone="danger"
                confirm="Delete this account and everything synced to it? Their Stripe subscription is cancelled; an Apple one only they can cancel. This can't be undone."
              />
            </div>
            <span class="muted" style="font-size: 13px">
              Refunds are made in Stripe, or by Apple for App Store purchases; they show up here once reported.
            </span>
          </Card>
        ) : null}
        <Card title="Payments">
          <Payments rows={listTransactions(db, { userId: u.id })} />
        </Card>
      </>,
    );
  });

  r.post('/admin/users/:id/grant-premium', (c) => {
    const id = c.req.param('id');
    const res = grant(c.get('admin'), id);
    return back(c, `/admin/users/${id}`, res.ok ? { ok: 'Premium given for a year' } : { err: res.error });
  });
  for (const on of [true, false])
    r.post(`/admin/users/:id/${on ? 'tester' : 'not-tester'}`, (c) => {
      const id = c.req.param('id') ?? '';
      const before = getUser(db, id);
      if (!before || !setTester(db, id, on)) return back(c, '/admin/users', { err: 'No such user' });
      audit(db, c.get('admin'), 'user.tester', { type: 'user', id }, { tester: !!before.tester }, { tester: on });
      return back(c, `/admin/users/${id}`, {
        ok: on ? 'Marked as a tester: hidden unless testers are included' : 'Counted as a customer again',
      });
    });
  r.post('/admin/users/:id/delete', async (c) => {
    const ok = await removeAccount(c.get('admin'), c.req.param('id'));
    return back(c, '/admin/users', ok ? { ok: 'Account deleted' } : { err: 'No such user' });
  });

  return r;
}

function planNote(u: UserRow): string {
  if (!u.sub) return 'no subscription';
  if (u.sub.promo) return `gift, ends ${day(u.sub.current_period_end)}`;
  if (u.plan === 'trial') return `trial ends ${day(u.sub.trial_end)}`;
  if (u.plan === 'premium')
    return `${u.sub.cancel_at_period_end ? 'cancels on' : 'renews'} ${day(u.sub.current_period_end)}`;
  return `Stripe status: ${u.sub.status}`;
}

function PlanPill({ u }: { u: UserRow }) {
  if (u.plan === 'premium')
    return (
      <span class="pill" style={`background: ${C.ink}; color: #FFFFFF`}>
        {u.sub?.promo ? 'Premium · gift' : 'Premium'}
      </span>
    );
  return <Pill status={u.plan === 'trial' ? 'trial' : 'free'} label={PLAN_LABEL[u.plan]} />;
}

function Tiles({ f }: { f: Funnel }) {
  const rate = f.trialCohort.ended ? Math.round((f.trialCohort.converted / f.trialCohort.ended) * 100) : null;
  return (
    <div class="row">
      <Stat label="Total users" value={num(f.totalUsers)} note={`+${num(f.newUsers)} new in the period`} />
      <Stat
        label="Paid subscribers"
        value={num(f.paidSubscribers)}
        note={`ARR ${money(f.arrCents)} · ${num(f.monthlySubscribers)} monthly${f.promoSubscribers ? ` · ${f.promoSubscribers} gifted` : ''}`}
      />
      <Stat
        label="Active trials"
        value={num(f.activeTrials)}
        note={`${num(f.trialsEndingSoon)} end in the next 48 hours`}
      />
      <Stat
        label="Trial → paid"
        value={rate === null ? '—' : `${rate}%`}
        note={`${num(f.trialCohort.converted)} of ${num(f.trialCohort.ended)} trials that ended converted`}
      />
    </div>
  );
}

function FunnelBars({ f }: { f: Funnel }) {
  const first = f.steps[0].value ?? 0;
  const known = f.steps.filter((s) => s.value !== null);
  const last = known[known.length - 1]?.value ?? 0;
  let prev: number | null = null;
  return (
    <>
      <div style="display: flex; flex-direction: column; gap: 12px">
        {f.steps.map((s) => {
          const rate = s.value !== null && prev ? `${Math.round((s.value / prev) * 100)}% continue` : null;
          if (s.value !== null) prev = s.value;
          return (
            <div style="display: flex; flex-direction: column; gap: 4px">
              {rate ? <span style="font-size: 12px; color: #666660">↓ {rate}</span> : null}
              <div style="display: grid; grid-template-columns: 110px 1fr 70px; align-items: center; gap: 10px; font-size: 14px">
                <span>{s.name}</span>
                <span style="height: 30px; background: #F2F2EF; border-radius: 4px; overflow: hidden; display: block">
                  {s.value === null ? (
                    <span style="display: flex; height: 30px; align-items: center; padding: 0 10px; font-size: 12px; color: #666660">
                      {s.note}
                    </span>
                  ) : (
                    <span
                      style={`display: block; height: 30px; border-radius: 0 4px 4px 0; width: ${first ? ((s.value / first) * 100).toFixed(1) : 0}%; background: #111111`}
                    ></span>
                  )}
                </span>
                <span class="num">{s.value === null ? '—' : num(s.value)}</span>
              </div>
            </div>
          );
        })}
      </div>
      <span style="font-size: 13px; color: #666660">
        {first
          ? `Overall: ${((last / first) * 100).toFixed(1)}% of store clicks become paying subscribers.`
          : 'No store clicks yet.'}{' '}
        Click → install is approximate: installs come from the stores and include traffic not from the landing.
      </span>
    </>
  );
}

function Weeks({ f }: { f: Funnel }) {
  const max = Math.max(1, ...f.weeks.map((w) => w.paid));
  return (
    <div style="display: flex; flex-direction: column; gap: 6px">
      <div style="height: 200px; display: flex; align-items: flex-end; gap: 6px; border-bottom: 1px solid #D8D7D2">
        {f.weeks.map((w) => (
          <span
            title={`Week of ${day(w.start)}: ${w.paid} new paid`}
            style={`flex: 1; height: ${((w.paid / max) * 100).toFixed(1)}%; min-height: ${w.paid ? 2 : 0}px; background: ${C.ink}; border-radius: 4px 4px 0 0; display: block`}
          ></span>
        ))}
      </div>
      <div style="display: flex; gap: 6px; font-size: 11px; color: #666660">
        {f.weeks.map((w) => (
          <span style="flex: 1; text-align: center">{w.start.slice(5).replace('-', '/')}</span>
        ))}
      </div>
    </div>
  );
}

function Payments({ rows }: { rows: Transaction[] }) {
  if (rows.length === 0) return <div class="empty">No payments yet. They arrive from Stripe and Apple.</div>;
  return (
    <div style="overflow-x: auto">
      <table class="t">
        <thead>
          <tr>
            <th>Date</th>
            <th>Transaction</th>
            <th>User</th>
            <th>Type</th>
            <th class="num">Amount</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr>
              <td>{dateTime(t.at)}</td>
              <td class="muted" style="font-size: 13px">
                {t.id}
              </td>
              <td>{t.user_id ? <a href={`/admin/users/${t.user_id}`}>{shortId(t.user_id)}</a> : '—'}</td>
              <td>{KIND_LABEL[t.kind] ?? t.kind}</td>
              <td class="num">{t.amount_cents < 0 ? `−${moneyIn(-t.amount_cents, t.currency)}` : moneyIn(t.amount_cents, t.currency)}</td>
              <td>
                <Pill
                  status={t.status === 'paid' ? 'done' : t.status}
                  label={t.status === 'paid' ? 'Paid' : t.status === 'failed' ? 'Failed' : 'Refunded'}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
