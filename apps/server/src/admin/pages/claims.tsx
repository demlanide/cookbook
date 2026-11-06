import { Hono } from 'hono';
import { z } from 'zod';

import { can, requireScreen, type AdminEnv } from '../auth';
import {
  ACTION_LABEL,
  ACTIONS,
  RESOLUTION_LABEL,
  SLA_HOURS,
  TYPE_LABEL,
  allowedActions,
  applyClaimAction,
  claimCounts,
  claimHistory,
  claimKpis,
  claimsCsv,
  getClaim,
  listClaims,
  type Claim,
  type ClaimAction,
  type ClaimStatus,
} from '../claims-data';
import { back, flash, render, type AdminDeps } from '../page';
import { Card, PageHeader, Pill, Segments, Stat, dateTime, day, num } from '../ui';

const TABS: { key: ClaimStatus; label: string }[] = [
  { key: 'new', label: 'New' },
  { key: 'in_review', label: 'In review' },
  { key: 'resolved', label: 'Resolved' },
];

const VERIFY_NOTE: Record<Claim['verification'], string> = {
  verified: 'The code was found on the credited account.',
  pending: 'Waiting for the code in their bio or a DM from the credited account.',
  unverified: 'Couldn’t tie them to the credited account. Only Ask for proof or Reject.',
};

const statusParam = (s: string | undefined): ClaimStatus | undefined =>
  s === 'new' || s === 'in_review' || s === 'resolved' ? s : undefined;

/** Creator claims (A6). Pages under /admin/claims, the JSON API and CSV under /admin/v1/claims. */
export function claimsRoutes({ db }: AdminDeps) {
  const r = new Hono<AdminEnv>();
  for (const p of ['/admin/claims', '/admin/v1/claims']) {
    r.use(p, requireScreen('claims'));
    r.use(`${p}/*`, requireScreen('claims'));
  }
  const editing = requireScreen('claims', 'edit');

  r.get('/admin/claims', (c) => {
    const tab = statusParam(c.req.query('status')) ?? 'new';
    const counts = claimCounts(db);
    const kpi = claimKpis(db);
    const list = listClaims(db, tab);
    const sel = (c.req.query('id') ? getClaim(db, c.req.query('id')!) : null) ?? list[0] ?? null;
    const mayEdit = can(c.get('admin'), 'claims', 'edit');
    return render(
      c,
      db,
      'claims',
      'Creator claims',
      <>
        <PageHeader
          title="Creator"
          italic="claims"
          sub={`Authorship complaints, credit fixes and profile claims · reply within ${SLA_HOURS} hours`}
          actions={
            <>
              <a class="btn secondary" href="/admin/recipes">
                Open recipe library
              </a>
              <a class="btn secondary" href={`/admin/v1/claims/export.csv?status=${tab}`}>
                Export CSV
              </a>
            </>
          }
        />
        {flash(c)}
        <div class="row">
          <Stat label="Open" value={num(kpi.open)} note={kpi.overdue ? `${kpi.overdue} past ${SLA_HOURS}h` : 'New + in review'} />
          <Stat
            label="Median time to resolve"
            value={kpi.medianDays === null ? '—' : `${kpi.medianDays}d`}
            note="Last 30 days"
          />
          <Stat label="Credits fixed" value={num(kpi.credited)} note="Last 30 days" />
          <Stat label="Recipes removed" value={num(kpi.removed)} note="Last 30 days" />
        </div>
        <div class="row" style="align-items: flex-start">
          <Card
            title="Queue"
            aside={
              <Segments
                label="Claim status"
                items={TABS.map((t) => ({ label: `${t.label} ${counts[t.key]}`, href: `/admin/claims?status=${t.key}`, on: t.key === tab }))}
              />
            }
            style="flex: 1 1 560px; overflow-x: auto"
          >
            {list.length === 0 ? (
              <div class="empty">Nothing here.</div>
            ) : (
              <table class="t">
                <thead>
                  <tr>
                    <th>Claim</th>
                    <th>Type</th>
                    <th>Creator</th>
                    <th>Recipe</th>
                    <th>Identity</th>
                    <th>Received</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((x) => (
                    <tr class={x.id === sel?.id ? 'on' : ''}>
                      <td>
                        <a href={`/admin/claims?status=${tab}&id=${x.id}`} style="font-weight: 600">
                          {x.ref}
                        </a>
                      </td>
                      <td>{TYPE_LABEL[x.type]}</td>
                      <td>{x.claimant}</td>
                      <td style="max-width: 200px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">{x.recipe.title}</td>
                      <td>
                        <Pill status={x.verification} label={cap(x.verification)} />
                      </td>
                      <td style={x.overdue ? 'color: #B3261E; font-weight: 600' : ''} title={x.overdue ? `Past the ${SLA_HOURS}-hour reply time` : ''}>
                        {x.overdue ? 'Overdue · ' : ''}
                        {ago(x.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          {sel ? <Detail claim={sel} tab={tab} mayEdit={mayEdit} history={claimHistory(db, sel.id)} /> : null}
        </div>
      </>,
    );
  });

  r.post('/admin/claims/:id/action', editing, async (c) => {
    const id = c.req.param('id');
    const f = await c.req.parseBody();
    const tab = statusParam(String(f.tab ?? '')) ?? 'new';
    const action = String(f.action ?? '') as ClaimAction;
    const to = `/admin/claims?status=${tab}&id=${id}`;
    if (!ACTIONS.includes(action)) return back(c, to, { err: 'Unknown action' });
    const res = applyClaimAction(db, c.get('admin'), id, action, {
      note: typeof f.note === 'string' ? f.note : null,
      doNotImport: f.do_not_import === '1',
    });
    if (!res.ok) return back(c, to, { err: res.error });
    return back(c, `/admin/claims?status=${res.claim.status}&id=${id}`, {
      ok: action === 'note' ? 'Note saved' : `${ACTION_LABEL[action]}: done`,
    });
  });

  // ---------- JSON (/admin/v1) ----------

  r.get('/admin/v1/claims/export.csv', (c) => {
    const status = statusParam(c.req.query('status'));
    return c.body(claimsCsv(db, status), 200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="claims-${status ?? 'all'}-${new Date().toISOString().slice(0, 10)}.csv"`,
    });
  });

  r.get('/admin/v1/claims', (c) => {
    const status = statusParam(c.req.query('status'));
    return c.json({ ok: true, counts: claimCounts(db), kpis: claimKpis(db), claims: listClaims(db, status) });
  });

  r.get('/admin/v1/claims/:id', (c) => {
    const claim = getClaim(db, c.req.param('id'));
    if (!claim) return c.json({ ok: false, error: 'not_found' }, 404);
    return c.json({ ok: true, claim, actions: allowedActions(claim), history: claimHistory(db, claim.id) });
  });

  r.post('/admin/v1/claims/:id/actions', editing, async (c) => {
    const body = z
      .object({ action: z.enum(ACTIONS), note: z.string().max(2000).nullable().optional(), doNotImport: z.boolean().optional() })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, error: 'invalid' }, 400);
    const id = c.req.param('id');
    if (!getClaim(db, id)) return c.json({ ok: false, error: 'not_found' }, 404);
    const res = applyClaimAction(db, c.get('admin'), id, body.data.action, body.data);
    if (!res.ok) return c.json({ ok: false, error: 'not_allowed', message: res.error }, 409);
    return c.json({ ok: true, claim: res.claim });
  });

  return r;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function ago(iso: string) {
  const h = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 3_600_000));
  if (h < 1) return 'just now';
  if (h < 48) return `${h}h ago`;
  return day(iso);
}

function Detail({ claim: x, tab, mayEdit, history }: { claim: Claim; tab: ClaimStatus; mayEdit: boolean; history: ReturnType<typeof claimHistory> }) {
  const allowed = mayEdit ? allowedActions(x) : [];
  const resolving = allowed.filter((a) => a !== 'note');
  const field = (label: string, value: unknown) => (
    <div style="display: flex; justify-content: space-between; gap: 12px; font-size: 13px">
      <span style="color: #666660">{label}</span>
      <span style="text-align: right; overflow-wrap: anywhere">{value as string}</span>
    </div>
  );
  return (
    <section aria-label={`Claim ${x.ref}`} class="card" style="flex: 1 1 380px; gap: 16px">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px">
        <span style="font-size: 13px; color: #666660">
          {x.ref} · {dateTime(x.createdAt)}
        </span>
        <Pill status={x.status} label={x.status === 'resolved' && x.resolution ? RESOLUTION_LABEL[x.resolution] : x.status === 'in_review' ? 'In review' : 'New'} />
      </div>
      <h2 style="margin: 0; font-size: 19px; font-weight: 600">{TYPE_LABEL[x.type]}</h2>
      {x.overdue ? <div class="flash bad">Past the {SLA_HOURS}-hour reply time.</div> : null}

      <div style="display: flex; align-items: center; gap: 12px">
        <span style="flex: 0 0 40px; height: 40px; border-radius: 20px; background: #F4F4F2; display: flex; align-items: center; justify-content: center; font-weight: 600">
          {x.claimant.replace(/^@/, '').charAt(0).toUpperCase()}
        </span>
        <span style="display: flex; flex-direction: column; min-width: 0">
          <span style="font-weight: 600; overflow-wrap: anywhere">{x.claimant}</span>
          <span style="font-size: 13px; color: #666660">
            {cap(x.recipe.platform)} · {x.email} · via {x.source}
          </span>
        </span>
      </div>

      <div style="display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border-radius: 14px; background: #FAFAF8">
        <div style="display: flex; align-items: center; gap: 8px">
          <span class="eyebrow">Identity</span>
          <Pill status={x.verification} label={cap(x.verification)} />
          <span style="margin-left: auto; font-size: 13px; font-family: ui-monospace, monospace">{x.code}</span>
        </div>
        <span style="font-size: 13px; color: #666660">{VERIFY_NOTE[x.verification]}</span>
      </div>

      {x.message ? (
        <div style="display: flex; flex-direction: column; gap: 6px">
          <span class="eyebrow">Message</span>
          <p style="margin: 0; font-size: 14px; line-height: 1.5; white-space: pre-wrap">{x.message}</p>
        </div>
      ) : null}

      <div style="display: flex; flex-direction: column; gap: 6px">
        <span class="eyebrow">Recipe in our library</span>
        <a href={`/admin/recipes?q=${encodeURIComponent(x.recipe.rcpId ?? x.recipe.title)}`} style="font-weight: 600">
          {x.recipe.title}
        </a>
        {field('ID', x.recipe.rcpId ?? '—')}
        {field('Credited to', x.recipe.credited ?? '—')}
        {x.creditTo ? field('Asks to credit', x.creditTo) : null}
        {field('Reach', `${num(x.recipe.saves)} saves`)}
        {field('In Discover', x.recipe.status === 'live' ? 'Yes' : cap(x.recipe.status))}
        {field('Source', <a href={x.recipe.sourceUrl}>{x.recipe.platform} post</a>)}
      </div>

      {resolving.length ? (
        <form method="post" action={`/admin/claims/${x.id}/action`} style="display: flex; flex-direction: column; gap: 10px">
          <input type="hidden" name="tab" value={tab} />
          <span class="eyebrow">Resolve</span>
          <textarea name="note" class="input" rows={2} style="min-height: 60px" placeholder="Note to the claimant (optional, added to the email)"></textarea>
          {resolving.includes('remove') ? (
            <label style="display: flex; align-items: center; gap: 8px; font-size: 13px">
              <input type="checkbox" name="do_not_import" value="1" /> On remove: don’t import this creator again
            </label>
          ) : null}
          <div style="display: flex; flex-wrap: wrap; gap: 8px">
            {resolving.map((a) => (
              <button
                type="submit"
                name="action"
                value={a}
                class={`btn ${a === 'remove' || a === 'reject' ? 'danger' : a === 'credit' || a === 'create_page' ? 'primary' : 'secondary'}`}
                onclick={
                  a === 'remove'
                    ? `return confirm(${JSON.stringify(`Remove “${x.recipe.title}” from Dinner Shelf and every collection?`)})`
                    : undefined
                }
              >
                {a === 'credit' && x.creditTo ? `Credit ${x.creditTo}` : ACTION_LABEL[a]}
              </button>
            ))}
          </div>
        </form>
      ) : null}

      <form method="post" action={`/admin/claims/${x.id}/action`} style="display: flex; flex-direction: column; gap: 8px">
        <input type="hidden" name="tab" value={tab} />
        <input type="hidden" name="action" value="note" />
        <label for="internal-note" class="eyebrow">
          Internal note
        </label>
        <textarea id="internal-note" name="note" class="input" rows={3} disabled={!mayEdit}>
          {x.internalNote ?? ''}
        </textarea>
        {mayEdit ? (
          <div>
            <button type="submit" class="btn secondary">
              Save note
            </button>
          </div>
        ) : null}
      </form>

      <div style="display: flex; flex-direction: column; gap: 8px">
        <span class="eyebrow">History</span>
        {history.map((h) => (
          <div style="display: flex; gap: 10px; font-size: 13px">
            <span style="flex: 0 0 120px; color: #666660">{dateTime(h.at)}</span>
            <span style="min-width: 0; overflow-wrap: anywhere">
              <b style="font-weight: 600">{h.action}</b>
              {h.who ? ` · ${h.who}` : ''}
              {h.note ? <span style="color: #666660"> — {h.note}</span> : null}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
