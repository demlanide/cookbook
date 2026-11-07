import { Hono, type Context } from 'hono';
import type { Child } from 'hono/jsx';
import { z } from 'zod';

import { can, requireScreen, type AdminEnv } from '../auth';
import { back, flash, render, type AdminDeps } from '../page';
import {
  dismissReports,
  editRecipe,
  ingredientLine,
  libraryStats,
  listRecipes,
  mergeRecipe,
  parseIngredientLines,
  PLATFORM_TABS,
  recipeDetail,
  recipeJson,
  RecipeActionError,
  REPORT_REASON_LABEL,
  reparseRecipe,
  setRecipeFlags,
  STATUS_TABS,
  type RecipeDetail,
  type RecipeEdit,
} from '../recipes-data';
import { ActionButton, C, Card, dateTime, day, num, PageHeader, Pill, Segments, Stat } from '../ui';

const PLATFORM_LABEL: Record<string, string> = {
  tiktok: 'TikTok',
  instagram: 'Instagram',
  youtube: 'YouTube',
  pinterest: 'Pinterest',
  website: 'Website',
};

/** A3 · Recipe library: every shared recipe, its numbers, and moderation. */
export function recipesRoutes({ db, importDeps }: AdminDeps) {
  const r = new Hono<AdminEnv>();
  for (const p of ['/admin/recipes', '/admin/recipes/*', '/admin/v1/recipes', '/admin/v1/recipes/*']) {
    r.use(p, requireScreen('recipes'));
  }
  const editGuard = requireScreen('recipes', 'edit');
  r.post('/admin/recipes/*', editGuard);
  r.on(['PATCH', 'POST'], '/admin/v1/recipes/*', editGuard);

  r.get('/admin/recipes', (c) => {
    const q = {
      status: c.req.query('status') ?? 'all',
      platform: c.req.query('platform') ?? 'all',
      q: c.req.query('q') ?? '',
    };
    const list = listRecipes(db, { ...q, limit: 100 });
    const selected = c.req.query('id') ?? list.items[0]?.rcpId ?? null;
    const detail = selected ? recipeDetail(db, selected) : null;
    const editing = c.req.query('edit') === '1' && detail && can(c.get('admin'), 'recipes', 'edit');
    const stats = libraryStats(db);
    const href = (patch: Record<string, string>) => {
      const u = new URLSearchParams({ ...q, ...patch });
      for (const [k, v] of [...u.entries()]) if (!v || v === 'all') u.delete(k);
      const s = u.toString();
      return `/admin/recipes${s ? `?${s}` : ''}`;
    };
    return render(
      c,
      db,
      'recipes',
      'Recipes',
      <>
        <PageHeader
          title="Recipe"
          italic="library"
          sub="One recipe per source ID · shared by every user who saves it"
          actions={
            <>
              <form method="get" action="/admin/recipes" style="display: flex; gap: 8px">
                {q.status !== 'all' ? <input type="hidden" name="status" value={q.status} /> : null}
                {q.platform !== 'all' ? <input type="hidden" name="platform" value={q.platform} /> : null}
                <input
                  class="input"
                  type="search"
                  name="q"
                  value={q.q}
                  placeholder="Title, rcp_id, @author or any link"
                  aria-label="Search recipes"
                  style="width: min(320px, 60vw)"
                />
              </form>
              <a class="btn primary" href="/admin/import">
                Import recipes
              </a>
            </>
          }
        />
        {flash(c)}
        <div class="row">
          <Stat
            label="Unique recipes"
            value={num(stats.unique)}
            note={`+${num(stats.newIn30)} parsed in the last 30 days`}
          />
          <Stat
            label="Links → recipes"
            value={num(stats.links)}
            note="every link people brought, one recipe per post"
          />
          <Stat label="Saves" value={num(stats.saves30)} note="last 30 days, from shares and Discover" />
          <Stat label="Needs review" value={num(stats.needsReview)} note="low parse confidence or admin imports" />
        </div>
        <section class="card" style="flex-basis: 100%; gap: 8px; background: #FAFAF8">
          <span class="eyebrow">How deduplication works</span>
          <span style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 13px">
            <code>tiktok.com/@cookwithmaya/video/7341…</code>→<code>tiktok:7341…</code>→<code>rcp_7f3a91c2</code>
          </span>
          <span class="muted" style="font-size: 13px">
            Short links, share links and reposts of the same post resolve to the same ID, so a video is parsed once.
          </span>
        </section>
        <div style="display: flex; flex-wrap: wrap; gap: 8px">
          <Segments
            label="Status"
            items={STATUS_TABS.map(([id, label]) => ({
              label: id === 'reported' && stats.reported ? `${label} · ${num(stats.reported)}` : label,
              href: href({ status: id }),
              on: q.status === id,
            }))}
          />
          <Segments
            label="Source"
            items={PLATFORM_TABS.map(([id, label]) => ({ label, href: href({ platform: id }), on: q.platform === id }))}
          />
        </div>
        <div class="row" style="align-items: flex-start">
          <section class="card" style="flex: 2 1 560px; overflow-x: auto">
            {list.items.length ? (
              <table class="t">
                <thead>
                  <tr>
                    <th>Recipe</th>
                    <th>ID</th>
                    <th class="num">Saves</th>
                    <th class="num">Links</th>
                    <th>Status</th>
                    <th>Parsed</th>
                  </tr>
                </thead>
                <tbody>
                  {list.items.map((i) => (
                    <tr class={i.rcpId === selected ? 'on' : ''}>
                      <td>
                        <a href={href({ id: i.rcpId })} style="display: flex; align-items: center; gap: 10px">
                          <Thumb src={i.image} size={40} />
                          <span style="display: flex; flex-direction: column; min-width: 0">
                            <span style="font-weight: 500">{i.title}</span>
                            <span class="muted" style="font-size: 12px">
                              {i.creator ?? 'No credit'} · {PLATFORM_LABEL[i.platform] ?? i.platform}
                            </span>
                          </span>
                        </a>
                      </td>
                      <td style="font-family: ui-monospace, monospace; font-size: 12px">{i.rcpId}</td>
                      <td class="num">{num(i.saves)}</td>
                      <td class="num">{num(i.links)}</td>
                      <td>
                        <Pill status={i.status} />
                      </td>
                      <td class="muted" style="white-space: nowrap">
                        {day(i.parsedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p class="empty">No recipes match these filters.</p>
            )}
            {list.total > list.items.length ? (
              <span class="muted" style="font-size: 13px">
                Showing {list.items.length} of {num(list.total)}. Narrow it down with search or filters.
              </span>
            ) : null}
          </section>
          {detail ? (
            <DetailCard
              d={detail}
              editing={!!editing}
              canEdit={can(c.get('admin'), 'recipes', 'edit')}
              self={href({ id: detail.row.rcp_id })}
            />
          ) : null}
        </div>
      </>,
    );
  });

  // ---------- Actions (forms) ----------

  const act = async (c: Context<AdminEnv>, rcp: string, fn: () => unknown | Promise<unknown>, ok: string) => {
    const to = `/admin/recipes?id=${encodeURIComponent(rcp)}`;
    try {
      await fn();
      return back(c, to, { ok });
    } catch (err) {
      if (err instanceof RecipeActionError) return back(c, to, { err: err.message });
      throw err;
    }
  };
  r.post('/admin/recipes/:rcp/approve', (c) =>
    act(
      c,
      c.req.param('rcp'),
      () => setRecipeFlags(db, c.get('admin'), c.req.param('rcp'), { status: 'live' }),
      'Approved: it’s live',
    ),
  );
  r.post('/admin/recipes/:rcp/hide', (c) =>
    act(
      c,
      c.req.param('rcp'),
      () => setRecipeFlags(db, c.get('admin'), c.req.param('rcp'), { status: 'hidden' }),
      'Hidden',
    ),
  );
  r.post('/admin/recipes/:rcp/unhide', (c) =>
    act(
      c,
      c.req.param('rcp'),
      () => setRecipeFlags(db, c.get('admin'), c.req.param('rcp'), { status: 'live' }),
      'Back to live',
    ),
  );
  r.post('/admin/recipes/:rcp/dismiss-reports', (c) =>
    act(
      c,
      c.req.param('rcp'),
      () => dismissReports(db, c.get('admin'), c.req.param('rcp')),
      'Reports dismissed: it stays as it was',
    ),
  );
  r.post('/admin/recipes/:rcp/eligible', async (c) => {
    const on = (await c.req.parseBody()).on === '1';
    return act(
      c,
      c.req.param('rcp'),
      () => setRecipeFlags(db, c.get('admin'), c.req.param('rcp'), { discoverEligible: on }),
      on ? 'Can go into Discover collections' : 'Kept out of Discover collections',
    );
  });
  r.post('/admin/recipes/:rcp/reparse', (c) =>
    act(
      c,
      c.req.param('rcp'),
      () => reparseRecipe(db, c.get('admin'), c.req.param('rcp'), importDeps),
      'Read again: new version saved',
    ),
  );
  r.post('/admin/recipes/:rcp/edit', async (c) => {
    const f = await c.req.parseBody();
    const s = (k: string) => String(f[k] ?? '');
    const n = (k: string) => (s(k).trim() === '' ? null : Number(s(k)));
    const kcal = n('kcal');
    const edit: RecipeEdit = {
      title: s('title'),
      servings: n('servings') ?? 1,
      totalMinutes: n('minutes'),
      ingredients: parseIngredientLines(s('ingredients')),
      steps: s('steps')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((text) => ({ text, timerSeconds: null, timerLabel: null })),
      nutrition:
        kcal === null
          ? null
          : { kcal, protein: n('protein') ?? 0, carbs: n('carbs') ?? 0, fat: n('fat') ?? 0, fiber: null, sodium: null },
    };
    return act(
      c,
      c.req.param('rcp'),
      () => editRecipe(db, c.get('admin'), c.req.param('rcp'), edit),
      'Saved as a new version',
    );
  });
  r.post('/admin/recipes/:rcp/merge', async (c) => {
    const target = String((await c.req.parseBody()).target ?? '').trim();
    const from = c.req.param('rcp');
    try {
      mergeRecipe(db, c.get('admin'), from, target);
      return back(c, `/admin/recipes?id=${encodeURIComponent(target)}`, { ok: `${from} merged into ${target}` });
    } catch (err) {
      if (err instanceof RecipeActionError)
        return back(c, `/admin/recipes?id=${encodeURIComponent(from)}`, { err: err.message });
      throw err;
    }
  });

  // ---------- JSON API ----------

  r.get('/admin/v1/recipes', (c) => {
    const limit = Math.min(200, Number(c.req.query('limit') ?? 50) || 50);
    const offset = Math.max(0, Number(c.req.query('cursor') ?? 0) || 0);
    const list = listRecipes(db, {
      status: c.req.query('status'),
      platform: c.req.query('platform'),
      q: c.req.query('q'),
      limit,
      offset,
    });
    const next = offset + list.items.length < list.total ? String(offset + list.items.length) : null;
    return c.json({ ok: true, total: list.total, items: list.items, nextCursor: next });
  });
  r.get('/admin/v1/recipes/:rcp', (c) => {
    const d = recipeDetail(db, c.req.param('rcp'));
    return d ? c.json({ ok: true, recipe: recipeJson(d) }) : c.json({ ok: false, error: 'not_found' }, 404);
  });
  const Patch = z.object({
    status: z.enum(['live', 'needs_review', 'failed', 'hidden']).optional(),
    discoverEligible: z.boolean().optional(),
    title: z.string().min(1).max(300).optional(),
    servings: z.number().int().positive().max(100).optional(),
    totalMinutes: z.number().int().positive().nullable().optional(),
    ingredients: z
      .array(z.object({ name: z.string().min(1), quantity: z.number().nullable(), unit: z.string() }))
      .optional(),
    steps: z
      .array(
        z.object({ text: z.string().min(1), timerSeconds: z.number().nullable(), timerLabel: z.string().nullable() }),
      )
      .optional(),
    nutrition: z
      .object({
        kcal: z.number(),
        protein: z.number(),
        carbs: z.number(),
        fat: z.number(),
        fiber: z.number().nullable(),
        sodium: z.number().nullable(),
      })
      .nullable()
      .optional(),
  });
  const json = async (c: Context<AdminEnv>, fn: () => unknown | Promise<unknown>) => {
    try {
      await fn();
      const d = recipeDetail(db, c.req.param('rcp') ?? '');
      return c.json({ ok: true, recipe: d ? recipeJson(d) : null });
    } catch (err) {
      if (err instanceof RecipeActionError) return c.json({ ok: false, error: 'refused', message: err.message }, 400);
      throw err;
    }
  };
  r.patch('/admin/v1/recipes/:rcp', async (c) => {
    const body = Patch.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, error: 'invalid', message: body.error.message }, 400);
    const p = body.data;
    const rcp = c.req.param('rcp');
    return json(c, () => {
      const content = ['title', 'servings', 'totalMinutes', 'ingredients', 'steps', 'nutrition'].some(
        (k) => p[k as keyof typeof p] !== undefined,
      );
      if (content) {
        const d = recipeDetail(db, rcp);
        if (!d) throw new RecipeActionError(`No recipe ${rcp}`);
        editRecipe(db, c.get('admin'), rcp, {
          title: p.title ?? d.row.title,
          servings: p.servings ?? d.row.servings,
          totalMinutes: p.totalMinutes === undefined ? d.row.total_minutes : p.totalMinutes,
          ingredients: p.ingredients ?? d.ingredients,
          steps: p.steps ?? d.steps,
          nutrition: p.nutrition === undefined ? d.nutrition : p.nutrition,
        });
      }
      if (p.status !== undefined || p.discoverEligible !== undefined) {
        setRecipeFlags(db, c.get('admin'), rcp, { status: p.status, discoverEligible: p.discoverEligible });
      }
    });
  });
  r.post('/admin/v1/recipes/:rcp/dismiss-reports', (c) =>
    json(c, () => dismissReports(db, c.get('admin'), c.req.param('rcp'))),
  );
  r.post('/admin/v1/recipes/:rcp/reparse', (c) =>
    json(c, () => reparseRecipe(db, c.get('admin'), c.req.param('rcp'), importDeps)),
  );
  r.post('/admin/v1/recipes/:rcp/merge', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { into?: unknown } | null;
    if (typeof body?.into !== 'string')
      return c.json({ ok: false, error: 'invalid', message: 'Send { into: rcp_id }' }, 400);
    const into = body.into;
    try {
      mergeRecipe(db, c.get('admin'), c.req.param('rcp'), into);
      const d = recipeDetail(db, into);
      return c.json({ ok: true, recipe: d ? recipeJson(d) : null });
    } catch (err) {
      if (err instanceof RecipeActionError) return c.json({ ok: false, error: 'refused', message: err.message }, 400);
      throw err;
    }
  });

  return r;
}

const Thumb = ({ src, size }: { src: string | null; size: number }) =>
  src ? (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      style={`width: ${size}px; height: ${size}px; border-radius: ${size / 2}px; object-fit: cover; background: ${C.surface}; flex: 0 0 auto`}
    />
  ) : (
    <span
      style={`width: ${size}px; height: ${size}px; border-radius: ${size / 2}px; background: ${C.surface}; flex: 0 0 auto`}
    ></span>
  );

/** The last 30 days of new saves as a small line. */
function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  const step = 280 / Math.max(1, values.length - 1);
  const d = values
    .map((v, i) => `${i ? 'L' : 'M'}${(i * step).toFixed(1)},${(44 - (v / max) * 40).toFixed(1)}`)
    .join(' ');
  return (
    <svg
      viewBox="0 0 280 48"
      preserveAspectRatio="none"
      role="img"
      aria-label={`New saves per day, ${values.join(', ')}`}
      style="width: 100%; height: 48px"
    >
      <path
        d={d}
        fill="none"
        stroke={C.accent}
        stroke-width="2"
        stroke-linejoin="round"
        stroke-linecap="round"
        vector-effect="non-scaling-stroke"
      ></path>
    </svg>
  );
}

const ACTION_LABEL: Record<string, string> = {
  'recipe.approve': 'Approved',
  'recipe.unhide': 'Unhidden',
  'recipe.hide': 'Hidden',
  'recipe.discover_eligible': 'Discover eligibility changed',
  'recipe.edit': 'Edited',
  'recipe.reparse': 'Re-parsed',
  'recipe.reparse_failed': 'Re-parse failed',
  'recipe.merge': 'Merged into another recipe',
  'recipe.merged_in': 'A duplicate was merged in',
  'recipe.reported_out': 'Left Discover after reports',
  'recipe.reports_dismissed': 'Reports dismissed',
  'import.create': 'Imported from the admin',
  'import.update': 'Re-imported from the admin',
};

/** Open reports from people in Discover, and what to do about them. */
function Reports({ d, canEdit, rcp }: { d: RecipeDetail; canEdit: boolean; rcp: string }) {
  const r = d.row;
  return (
    <section
      aria-label="Reports"
      style={`display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; border-radius: 14px; background: ${C.badBg}`}
    >
      <span style={`font-size: 13px; font-weight: 600; color: ${C.bad}`}>
        {d.reports.length} open {d.reports.length === 1 ? 'report' : 'reports'}
        {r.hidden_by_reports && r.status === 'needs_review' ? ' · taken out of Discover until you decide' : ''}
      </span>
      {d.reports.map((x) => (
        <span style="display: flex; flex-direction: column; gap: 1px; font-size: 13px">
          <span>
            <strong>{REPORT_REASON_LABEL[x.reason] ?? x.reason}</strong>
            <span class="muted"> · {dateTime(x.created_at)}</span>
          </span>
          {x.note ? <span class="muted">“{x.note}”</span> : null}
        </span>
      ))}
      {canEdit && !r.merged_into ? (
        <span style="display: flex; flex-wrap: wrap; gap: 8px">
          <ActionButton
            action={`/admin/recipes/${rcp}/dismiss-reports`}
            label={r.hidden_by_reports && r.status === 'needs_review' ? 'Dismiss and put back' : 'Dismiss reports'}
          />
          {r.status !== 'hidden' && r.status !== 'removed' ? (
            <ActionButton
              action={`/admin/recipes/${rcp}/hide`}
              label="Hide recipe"
              tone="danger"
              confirm="Hide this recipe? It leaves search and Discover; people who saved it keep it."
            />
          ) : null}
        </span>
      ) : null}
    </section>
  );
}

function DetailCard({
  d,
  editing,
  canEdit,
  self,
}: {
  d: RecipeDetail;
  editing: boolean;
  canEdit: boolean;
  self: string;
}) {
  const r = d.row;
  const stats: [string, Child][] = [
    ['Saves', num(d.saves)],
    ['In meal plans', num(d.inMealPlans)],
    ['Cooked', num(d.cooked)],
    ['Version', `v${r.version}`],
    ['Discover', r.discover_eligible ? 'Eligible' : 'Not eligible'],
    ['Came from', r.created_via === 'admin_import' ? 'Admin import' : 'People’s imports'],
  ];
  const rcp = encodeURIComponent(r.rcp_id);
  return (
    <aside class="card" aria-label="Recipe details" style="flex: 1 1 340px; max-width: 460px; gap: 14px">
      {d.image ? (
        <img
          src={d.image}
          alt={r.title}
          style="width: 100%; height: 180px; object-fit: cover; border-radius: 16px; background: #F4F4F2"
        />
      ) : null}
      <div style="display: flex; flex-direction: column; gap: 4px">
        <span class="eyebrow" style="color: #9C4126">
          {PLATFORM_LABEL[r.platform] ?? r.platform} · {d.creator ?? 'No credit'}
        </span>
        <span class="display" style="font-size: 24px; line-height: 1.15">
          {r.title}
        </span>
        <span style="display: flex; align-items: center; gap: 10px; font-size: 13px">
          <code>{r.rcp_id}</code>
          <button
            type="button"
            class="linkBtn"
            onclick={`navigator.clipboard.writeText(${JSON.stringify(r.rcp_id)}).then(()=>{this.textContent='Copied'})`}
          >
            Copy
          </button>
          <Pill status={r.status} />
        </span>
        <a
          href={r.source_url}
          target="_blank"
          rel="noreferrer noopener"
          class="muted"
          style="font-size: 12px; word-break: break-all"
        >
          {r.source_url}
        </a>
      </div>
      {d.mergedInto ? (
        <a class="flash" href={`/admin/recipes?id=${encodeURIComponent(d.mergedInto)}`}>
          Merged into {d.mergedInto}. Links and saves live there now.
        </a>
      ) : null}
      {d.openClaim ? (
        <a class="flash bad" href={`/admin/claims/${encodeURIComponent(d.openClaim.id)}`}>
          Open creator claim ({d.openClaim.action.replace(/_/g, ' ')}) since {day(d.openClaim.created_at)} → review it
        </a>
      ) : null}
      {d.reports.length ? <Reports d={d} canEdit={canEdit} rcp={rcp} /> : null}
      <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px">
        {stats.map(([k, v]) => (
          <span style="display: flex; flex-direction: column; gap: 2px">
            <span class="muted" style="font-size: 12px">
              {k}
            </span>
            <span style="font-size: 15px; font-weight: 600">{v}</span>
          </span>
        ))}
      </div>
      <div style="display: flex; flex-direction: column; gap: 4px">
        <span style="display: flex; justify-content: space-between; font-size: 13px">
          <span class="muted">New saves, last 30 days</span>
          <span style="font-weight: 600">{num(d.spark.reduce((a, b) => a + b, 0))}</span>
        </span>
        <Sparkline values={d.spark} />
      </div>
      <div style="display: flex; flex-direction: column; gap: 6px">
        <span style="font-size: 13px; font-weight: 600">
          {d.links.length} {d.links.length === 1 ? 'link' : 'links'} → 1 recipe
        </span>
        {d.links.map((l) => (
          <span style="display: flex; justify-content: space-between; gap: 10px; font-size: 12px">
            <code style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">{l.key}</code>
            <span class="muted" style="white-space: nowrap">
              {num(l.saves)} saves
            </span>
          </span>
        ))}
      </div>
      <span class="muted" style="font-size: 12px">
        Parsed {dateTime(r.created_at)} · updated {dateTime(r.updated_at)} (UTC)
      </span>
      {canEdit && !r.merged_into ? (
        <div style="display: flex; flex-wrap: wrap; gap: 8px">
          {r.status === 'needs_review' || r.status === 'pending' ? (
            <ActionButton action={`/admin/recipes/${rcp}/approve`} label="Approve" tone="primary" />
          ) : null}
          <ActionButton action={`/admin/recipes/${rcp}/reparse`} label="Re-parse" />
          <a class="btn" href={`${self}&edit=1`}>
            Edit
          </a>
          {r.status === 'hidden' ? (
            <ActionButton action={`/admin/recipes/${rcp}/unhide`} label="Unhide" />
          ) : r.status !== 'removed' ? (
            <ActionButton
              action={`/admin/recipes/${rcp}/hide`}
              label="Hide"
              confirm="Hide this recipe? It leaves search and Discover; people who saved it keep it."
            />
          ) : null}
          <ActionButton
            action={`/admin/recipes/${rcp}/eligible`}
            label={r.discover_eligible ? 'Not for Discover' : 'Mark Discover-eligible'}
            fields={{ on: r.discover_eligible ? '0' : '1' }}
          />
        </div>
      ) : null}
      {canEdit && editing ? <EditForm d={d} /> : null}
      {canEdit && !r.merged_into ? (
        <form
          method="post"
          action={`/admin/recipes/${rcp}/merge`}
          style="display: flex; gap: 8px; align-items: center"
          onsubmit="return confirm('Merge this recipe into the other one? Its links and saves move there and it becomes a redirect. This can’t be undone.')"
        >
          <input
            class="input"
            name="target"
            placeholder="Merge into rcp_…"
            pattern="rcp_[0-9a-f]{8}"
            required
            style="flex: 1; min-width: 0"
          />
          <button class="btn danger" type="submit">
            Merge
          </button>
        </form>
      ) : null}
      {d.versions.length ? (
        <div style="display: flex; flex-direction: column; gap: 4px">
          <span style="font-size: 13px; font-weight: 600">Earlier versions</span>
          {d.versions.map((v) => (
            <span class="muted" style="font-size: 12px">
              v{v.version} · replaced by {v.reason === 'reparse' ? 're-parse' : v.reason} {dateTime(v.at)}
              {v.by ? ` · ${v.by}` : ''}
            </span>
          ))}
        </div>
      ) : null}
      {d.history.length ? (
        <div style="display: flex; flex-direction: column; gap: 4px">
          <span style="font-size: 13px; font-weight: 600">History</span>
          {d.history.slice(0, 12).map((h) => (
            <span class="muted" style="font-size: 12px">
              {dateTime(h.at)} · {ACTION_LABEL[h.action] ?? h.action}
              {h.admin_name ? ` · ${h.admin_name}` : ''}
            </span>
          ))}
        </div>
      ) : null}
    </aside>
  );
}

function EditForm({ d }: { d: RecipeDetail }) {
  const r = d.row;
  const n = d.nutrition;
  const field = 'display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #666660';
  return (
    <form
      method="post"
      action={`/admin/recipes/${encodeURIComponent(r.rcp_id)}/edit`}
      style="display: flex; flex-direction: column; gap: 10px"
    >
      <span style="font-size: 13px; font-weight: 600">Edit (saves a new version; rcp_id stays)</span>
      <label style={field}>
        Title
        <input class="input" name="title" value={r.title} required />
      </label>
      <div style="display: flex; gap: 8px">
        <label style={`${field}; flex: 1`}>
          Servings
          <input class="input" name="servings" type="number" min="1" value={String(r.servings)} />
        </label>
        <label style={`${field}; flex: 1`}>
          Total min
          <input
            class="input"
            name="minutes"
            type="number"
            min="1"
            value={r.total_minutes ? String(r.total_minutes) : ''}
          />
        </label>
      </div>
      <label style={field}>
        Ingredients, one per line: amount unit | name
        <textarea class="input" name="ingredients" rows={8}>
          {d.ingredients.map(ingredientLine).join('\n')}
        </textarea>
      </label>
      <label style={field}>
        Steps, one per line
        <textarea class="input" name="steps" rows={8}>
          {d.steps.map((s) => s.text).join('\n')}
        </textarea>
      </label>
      <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px">
        {(
          [
            ['kcal', 'kcal', n?.kcal],
            ['protein', 'Protein g', n?.protein],
            ['carbs', 'Carbs g', n?.carbs],
            ['fat', 'Fat g', n?.fat],
          ] as const
        ).map(([name, label, v]) => (
          <label style={field}>
            {label}
            <input
              class="input"
              name={name}
              type="number"
              min="0"
              step="any"
              value={v === undefined ? '' : String(v)}
            />
          </label>
        ))}
      </div>
      <div style="display: flex; gap: 8px">
        <button class="btn primary" type="submit">
          Save version
        </button>
        <a class="btn" href={`/admin/recipes?id=${encodeURIComponent(r.rcp_id)}`}>
          Cancel
        </a>
      </div>
    </form>
  );
}
