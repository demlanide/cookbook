import { Hono } from 'hono';

import { can, requireScreen, type AdminEnv } from '../auth';
import { back, flash, render, type AdminDeps } from '../page';
import { listTesters, markTester, testerCounts, testersCsv, type Tester, type TesterMark } from '../testers-data';
import { Card, PageHeader, Pill, Segments, Stat, day, num } from '../ui';

type Filter = 'all' | Tester['status'];
const parseFilter = (s: string | undefined): Filter => (s === 'verified' || s === 'pending' ? s : 'all');
const MARK_LABEL: Record<TesterMark, [string, string]> = {
  contacted: ['Mark contacted', 'Contacted'],
  premium: ['Mark Premium granted', 'Premium granted'],
};

/**
 * Android testers from the landing page. The team writes to each verified one with the Play invite
 * and grants the free month by hand; the toggles here only record that it was done.
 */
export function testersRoutes({ db }: AdminDeps) {
  const r = new Hono<AdminEnv>();
  for (const p of ['/admin/testers', '/admin/testers/*', '/admin/v1/testers', '/admin/v1/testers/*']) {
    r.use(p, requireScreen('testers'));
  }

  r.get('/admin/testers', (c) => {
    const filter = parseFilter(c.req.query('status'));
    const counts = testerCounts(db);
    const list = listTesters(db, filter === 'all' ? undefined : filter);
    const mayEdit = can(c.get('admin'), 'testers', 'edit');
    const toggle = (t: Tester, mark: TesterMark) => {
      const at = mark === 'contacted' ? t.contacted_at : t.premium_granted_at;
      const [off, on] = MARK_LABEL[mark];
      if (!mayEdit || t.status !== 'verified') return at ? `${on} ${day(at)}` : '—';
      return (
        <form method="post" action="/admin/testers/mark" style="display: inline">
          <input type="hidden" name="email" value={t.email} />
          <input type="hidden" name="mark" value={mark} />
          <input type="hidden" name="on" value={at ? '0' : '1'} />
          <input type="hidden" name="status" value={filter} />
          <button
            type="submit"
            class={`btn ${at ? 'primary' : 'secondary'}`}
            aria-pressed={at ? 'true' : 'false'}
            title={at ? 'Click to clear' : undefined}
          >
            {at ? `${on} · ${day(at)}` : off}
          </button>
        </form>
      );
    };
    return render(
      c,
      db,
      'testers',
      'Android testers',
      <>
        <PageHeader
          title="Android"
          italic="testers"
          sub="People who asked to test the Android app from the landing page. Write to each verified one with the Google Play invite and give them their free month by hand."
          actions={
            <a
              class="btn secondary"
              href={`/admin/v1/testers/export.csv${filter === 'all' ? '' : `?status=${filter}`}`}
            >
              Export CSV
            </a>
          }
        />
        {flash(c)}
        <div class="row">
          <Stat label="Verified" value={num(counts.verified)} note="Confirmed their email" />
          <Stat label="Waiting for a code" value={num(counts.pending)} note="Asked, not confirmed yet" />
          <Stat
            label="Contacted"
            value={num(counts.contacted)}
            note={`${num(counts.verified - counts.contacted)} still to write to`}
          />
          <Stat label="Premium granted" value={num(counts.premium)} />
        </div>
        <Card
          title="Testers"
          aside={
            <Segments
              label="Tester status"
              items={(['all', 'verified', 'pending'] as const).map((f) => ({
                label:
                  f === 'all' ? 'All' : f === 'verified' ? `Verified ${counts.verified}` : `Pending ${counts.pending}`,
                href: f === 'all' ? '/admin/testers' : `/admin/testers?status=${f}`,
                on: f === filter,
              }))}
            />
          }
          style="overflow-x: auto"
        >
          {list.length === 0 ? (
            <div class="empty">No testers yet.</div>
          ) : (
            <table class="t">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Status</th>
                  <th>Verified</th>
                  <th>Placement</th>
                  <th>Country</th>
                  <th>Contacted</th>
                  <th>Premium</th>
                </tr>
              </thead>
              <tbody>
                {list.map((t) => (
                  <tr>
                    <td style="overflow-wrap: anywhere">
                      <a href={`mailto:${t.email}`}>{t.email}</a>
                    </td>
                    <td>
                      <Pill status={t.status} />
                    </td>
                    <td>{day(t.verified_at)}</td>
                    <td>{t.placement ?? '—'}</td>
                    <td>{t.country ?? '—'}</td>
                    <td>{toggle(t, 'contacted')}</td>
                    <td>{toggle(t, 'premium')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </>,
    );
  });

  r.post('/admin/testers/mark', requireScreen('testers', 'edit'), async (c) => {
    const f = await c.req.parseBody();
    const filter = parseFilter(String(f.status ?? ''));
    const to = filter === 'all' ? '/admin/testers' : `/admin/testers?status=${filter}`;
    const mark = String(f.mark ?? '');
    if (mark !== 'contacted' && mark !== 'premium') return back(c, to, { err: 'Unknown change' });
    if (!markTester(db, c.get('admin'), String(f.email ?? ''), mark, f.on === '1'))
      return back(c, to, { err: 'No such tester' });
    return back(c, to, { ok: 'Saved' });
  });

  // ---------- JSON (/admin/v1) ----------

  r.get('/admin/v1/testers/export.csv', (c) => {
    const filter = parseFilter(c.req.query('status'));
    return c.body(testersCsv(db, filter === 'all' ? undefined : filter), 200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="android-testers-${filter}-${new Date().toISOString().slice(0, 10)}.csv"`,
    });
  });

  r.get('/admin/v1/testers', (c) => {
    const filter = parseFilter(c.req.query('status'));
    return c.json({
      ok: true,
      counts: testerCounts(db),
      testers: listTesters(db, filter === 'all' ? undefined : filter),
    });
  });

  return r;
}
