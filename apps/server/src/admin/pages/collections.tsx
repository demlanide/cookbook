import { Hono } from 'hono';
import { z } from 'zod';

import { audit } from '../audit';
import { can, requireScreen, type AdminEnv } from '../auth';
import {
  addItem,
  candidates,
  collectionItems,
  createCollection,
  getCollection,
  listCollections,
  moveItem,
  rankMode,
  removeItem,
  setItems,
  updateCollection,
  type CollectionStatus,
  type CollectionView,
} from '../collections-data';
import type { Db } from '../../db';
import { moveCollection, setManualOrder, setRankMode, startCollectionTimers } from '../collections-rank';
import { back, flash, render, type AdminDeps } from '../page';
import { ActionButton, Card, PageHeader, Pill, dateTime, num } from '../ui';

const STATUSES: CollectionStatus[] = ['draft', 'scheduled', 'live'];
const STATUS_LABEL: Record<CollectionStatus, string> = { draft: 'Draft', scheduled: 'Scheduled', live: 'Live' };

const Patch = z.object({
  title: z.string().max(160).optional(),
  blurb: z.string().max(600).optional(),
  slug: z.string().max(60).optional(),
  status: z.enum(['draft', 'scheduled', 'live']).optional(),
  publish_at: z.string().max(40).nullable().optional(),
});

/** Collections & ranking (A5): what shows in Discover, and in which order. */
export function collectionsRoutes({ db }: AdminDeps) {
  startCollectionTimers(db);
  const r = new Hono<AdminEnv>();
  for (const p of ['/admin/collections', '/admin/v1/discover-collections', '/admin/v1/discover']) {
    r.use(p, requireScreen('collections'));
    r.use(`${p}/*`, requireScreen('collections'));
  }
  const editing = requireScreen('collections', 'edit');

  // ---------- Pages ----------

  r.get('/admin/collections', (c) => {
    const cols = listCollections(db);
    const mode = rankMode(db);
    const selId = c.req.query('id') ?? cols[0]?.id;
    const sel = cols.find((x) => x.id === selId) ?? null;
    const q = c.req.query('q') ?? '';
    const mayEdit = can(c.get('admin'), 'collections', 'edit');
    return render(
      c,
      db,
      'collections',
      'Collections & ranking',
      <>
        <PageHeader
          title="Collections"
          italic="& ranking"
          sub="What shows in Discover, and in which order"
          actions={mayEdit ? <ActionButton action="/admin/collections/new" label="New collection" tone="primary" /> : null}
        />
        {flash(c)}
        <div class="row" style="align-items: flex-start">
          <Card
            title="Discover order"
            aside={
              <form method="post" action="/admin/collections/mode" role="radiogroup" aria-label="Ranking mode" class="segments">
                {sel ? <input type="hidden" name="id" value={sel.id} /> : null}
                {(['manual', 'auto'] as const).map((m) => (
                  <button
                    type="submit"
                    name="to"
                    value={m}
                    role="radio"
                    aria-checked={mode === m ? 'true' : 'false'}
                    class={mode === m ? 'seg on' : 'seg'}
                    disabled={!mayEdit}
                    style={`border: 0; font-family: inherit; cursor: pointer;${mode === m ? '' : ' background: transparent'}`}
                  >
                    {m === 'manual' ? 'Manual' : 'Auto by score'}
                  </button>
                ))}
              </form>
            }
            style="flex: 1 1 460px"
          >
            <span style="font-size: 13px; color: #666660; line-height: 1.5">
              {mode === 'manual'
                ? 'Use the arrows to set the order users see in Discover. Drafts and scheduled collections stay hidden until they go live.'
                : 'Score = save rate × 0.7 + reach. Recomputed every hour from the last 7 days. A new collection with no views yet goes first for 48 hours.'}
            </span>
            {cols.length === 0 ? (
              <div class="empty">No collections yet. “New collection” starts a draft.</div>
            ) : (
              <div style="display: flex; flex-direction: column">
                {cols.map((x, i) => (
                  <CollectionLine col={x} rank={i + 1} selected={x.id === sel?.id} manual={mode === 'manual'} mayEdit={mayEdit} />
                ))}
              </div>
            )}
          </Card>
          {sel ? <Editor db={db} col={sel} q={q} mayEdit={mayEdit} /> : null}
        </div>
      </>,
    );
  });

  r.post('/admin/collections/mode', editing, async (c) => {
    const f = await c.req.parseBody();
    const to = f.to === 'auto' ? 'auto' : 'manual';
    const id = typeof f.id === 'string' ? f.id : '';
    const before = rankMode(db);
    if (before !== to) {
      setRankMode(db, to);
      audit(db, c.get('admin'), 'discover.mode', { type: 'discover', id: 'mode' }, before, to);
    }
    return c.redirect(`/admin/collections${id ? `?id=${id}` : ''}`);
  });

  r.post('/admin/collections/new', editing, (c) => {
    const id = createCollection(db);
    audit(db, c.get('admin'), 'collection.create', { type: 'collection', id }, undefined, { status: 'draft' });
    return back(c, `/admin/collections?id=${id}`, { ok: 'New draft collection' });
  });

  r.post('/admin/collections/:id/move', editing, async (c) => {
    const id = c.req.param('id');
    const dir = (await c.req.parseBody()).dir === 'down' ? 1 : -1;
    moveCollection(db, id, dir);
    audit(db, c.get('admin'), 'collection.move', { type: 'collection', id }, undefined, { dir });
    return c.redirect(`/admin/collections?id=${id}`);
  });

  r.post('/admin/collections/:id', editing, async (c) => {
    const id = c.req.param('id');
    const f = await c.req.parseBody();
    const before = getCollection(db, id);
    const err = updateCollection(db, id, {
      title: String(f.title ?? ''),
      blurb: String(f.blurb ?? ''),
      slug: String(f.slug ?? ''),
      status: STATUSES.includes(f.status as CollectionStatus) ? (f.status as CollectionStatus) : undefined,
      publish_at: f.publish_at ? `${String(f.publish_at)}Z` : null,
    });
    if (err) return back(c, `/admin/collections?id=${id}`, { err });
    audit(db, c.get('admin'), 'collection.update', { type: 'collection', id }, before, getCollection(db, id));
    return back(c, `/admin/collections?id=${id}`, { ok: 'Saved' });
  });

  r.post('/admin/collections/:id/items', editing, async (c) => {
    const id = c.req.param('id');
    const ref = String((await c.req.parseBody()).recipe ?? '');
    const err = addItem(db, id, ref);
    if (err) return back(c, `/admin/collections?id=${id}`, { err });
    audit(db, c.get('admin'), 'collection.add_recipe', { type: 'collection', id }, undefined, { recipe: ref });
    return c.redirect(`/admin/collections?id=${id}`);
  });

  r.post('/admin/collections/:id/items/:recipe/:op', editing, async (c) => {
    const { id, recipe, op } = c.req.param();
    if (op === 'remove') removeItem(db, id, recipe);
    else moveItem(db, id, recipe, op === 'down' ? 1 : -1);
    audit(db, c.get('admin'), `collection.${op === 'remove' ? 'remove_recipe' : 'move_recipe'}`, { type: 'collection', id }, undefined, {
      recipe,
      op,
    });
    return c.redirect(`/admin/collections?id=${id}`);
  });

  // ---------- JSON (/admin/v1) ----------

  const json = (c: { req: { json: () => Promise<unknown> } }) => c.req.json().catch(() => null);

  r.get('/admin/v1/discover-collections', (c) =>
    c.json({ ok: true, mode: rankMode(db), collections: listCollections(db).map(publicView) }),
  );

  r.get('/admin/v1/discover-collections/:id', (c) => {
    const col = listCollections(db).find((x) => x.id === c.req.param('id'));
    if (!col) return c.json({ ok: false, error: 'not_found' }, 404);
    return c.json({ ok: true, collection: { ...publicView(col), items: collectionItems(db, col.id, true) } });
  });

  r.post('/admin/v1/discover-collections', editing, async (c) => {
    const body = (await json(c)) as { title?: unknown } | null;
    const id = createCollection(db, typeof body?.title === 'string' && body.title.trim().length >= 3 ? body.title.trim() : undefined);
    audit(db, c.get('admin'), 'collection.create', { type: 'collection', id }, undefined, { status: 'draft' });
    return c.json({ ok: true, id });
  });

  r.patch('/admin/v1/discover-collections/:id', editing, async (c) => {
    const id = c.req.param('id');
    const body = Patch.safeParse(await json(c));
    if (!body.success) return c.json({ ok: false, error: 'invalid' }, 400);
    const before = getCollection(db, id);
    if (!before) return c.json({ ok: false, error: 'not_found' }, 404);
    const err = updateCollection(db, id, body.data);
    if (err) return c.json({ ok: false, error: 'invalid', message: err }, 400);
    audit(db, c.get('admin'), 'collection.update', { type: 'collection', id }, before, getCollection(db, id));
    return c.json({ ok: true });
  });

  r.put('/admin/v1/discover-collections/order', editing, async (c) => {
    const body = z.object({ ids: z.array(z.string()).max(500) }).safeParse(await json(c));
    if (!body.success) return c.json({ ok: false, error: 'invalid' }, 400);
    setManualOrder(db, body.data.ids);
    audit(db, c.get('admin'), 'discover.order', { type: 'discover', id: 'order' }, undefined, body.data.ids);
    return c.json({ ok: true });
  });

  r.put('/admin/v1/discover/mode', editing, async (c) => {
    const body = z.object({ mode: z.enum(['manual', 'auto']) }).safeParse(await json(c));
    if (!body.success) return c.json({ ok: false, error: 'invalid' }, 400);
    const before = rankMode(db);
    setRankMode(db, body.data.mode);
    audit(db, c.get('admin'), 'discover.mode', { type: 'discover', id: 'mode' }, before, body.data.mode);
    return c.json({ ok: true });
  });

  r.put('/admin/v1/discover-collections/:id/items', editing, async (c) => {
    const id = c.req.param('id');
    const body = z.object({ rcp_ids: z.array(z.string()).max(60) }).safeParse(await json(c));
    if (!body.success) return c.json({ ok: false, error: 'invalid' }, 400);
    if (!getCollection(db, id)) return c.json({ ok: false, error: 'not_found' }, 404);
    const before = collectionItems(db, id, true).map((i) => i.rcp_id);
    const err = setItems(db, id, body.data.rcp_ids);
    if (err) return c.json({ ok: false, error: 'invalid', message: err }, 400);
    audit(db, c.get('admin'), 'collection.items', { type: 'collection', id }, before, body.data.rcp_ids);
    return c.json({ ok: true });
  });

  return r;
}

function publicView(col: CollectionView) {
  return {
    id: col.id,
    number: col.number,
    title: col.title,
    slug: col.slug,
    status: col.status,
    publish_at: col.publish_at,
    published_at: col.published_at,
    manual_rank: col.manual_rank,
    score: col.score,
    views7d: col.views,
    saves7d: col.saves,
    recipeCount: col.recipeCount,
    droppedRecipes: col.dropped,
  };
}

function CollectionLine({
  col,
  rank,
  selected,
  manual,
  mayEdit,
}: {
  col: CollectionView;
  rank: number;
  selected: boolean;
  manual: boolean;
  mayEdit: boolean;
}) {
  const meta = `${col.recipeCount} recipes${col.views ? ` · ${num(col.views)} views · ${num(col.saves)} saves` : ''}`;
  return (
    <div
      style={`display: flex; align-items: center; gap: 10px; padding: 10px 8px; border-radius: 14px;${selected ? ' background: #F4F4F2;' : ' border-bottom: 1px solid #F2F2EF;'}`}
    >
      <span style="flex: 0 0 22px; font-size: 13px; font-weight: 600; color: #666660; font-variant-numeric: tabular-nums">{rank}</span>
      <a href={`/admin/collections?id=${col.id}`} style="flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; text-decoration: none">
        <span style="flex: 0 0 44px; height: 44px; border-radius: 22px; overflow: hidden; background: #F4F4F2; display: block">
          {col.cover[0] ? <img src={col.cover[0]} alt="" style="width: 100%; height: 100%; object-fit: cover; display: block" /> : null}
        </span>
        <span style="min-width: 0; display: flex; flex-direction: column; gap: 2px">
          <span style="font-size: 14px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">{col.title}</span>
          <span style="font-size: 12px; color: #666660">{meta}</span>
        </span>
      </a>
      <Pill status={col.status} label={STATUS_LABEL[col.status]} />
      <span style="flex: 0 0 44px; text-align: right; font-size: 13px; font-weight: 600; font-variant-numeric: tabular-nums" title="Score">
        {col.liveScore ?? '—'}
      </span>
      {manual && mayEdit ? (
        <span style="display: flex; gap: 2px">
          <MoveButton action={`/admin/collections/${col.id}/move`} dir="up" label={`Move ${col.title} up`} />
          <MoveButton action={`/admin/collections/${col.id}/move`} dir="down" label={`Move ${col.title} down`} />
        </span>
      ) : null}
    </div>
  );
}

function MoveButton({ action, dir, label }: { action: string; dir: 'up' | 'down' | 'remove'; label: string }) {
  const d = dir === 'up' ? 'M6 15l6-6 6 6' : dir === 'down' ? 'M6 9l6 6 6-6' : 'M6 6l12 12M18 6 6 18';
  return (
    <form method="post" action={action} style="display: inline">
      <input type="hidden" name="dir" value={dir} />
      <button
        type="submit"
        aria-label={label}
        style="width: 30px; height: 30px; padding: 0; border: 1px solid #E0E0DC; border-radius: 15px; background: #FFFFFF; color: #111111; display: flex; align-items: center; justify-content: center; cursor: pointer"
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d={d}></path>
        </svg>
      </button>
    </form>
  );
}

function Editor({ db, col, q, mayEdit }: { db: Db; col: CollectionView; q: string; mayEdit: boolean }) {
  const items = collectionItems(db, col.id);
  const found = mayEdit ? candidates(db, col.id, q) : [];
  const rate = col.views ? `${((col.saves / col.views) * 100).toFixed(1)}%` : '—';
  const when =
    col.status === 'scheduled' && col.publish_at
      ? `Goes live ${dateTime(col.publish_at)} UTC`
      : col.status === 'live'
        ? `Live since ${dateTime(col.published_at)} UTC`
        : 'Not visible to users';
  const localValue = col.publish_at ? col.publish_at.slice(0, 16) : '';
  return (
    <section aria-label="Edit collection" class="card" style="flex: 1 1 420px; gap: 18px">
      <form method="post" action={`/admin/collections/${col.id}`} style="display: flex; flex-direction: column; gap: 16px">
        <div style="display: flex; gap: 16px; align-items: flex-end">
          <div aria-hidden="true" style="display: flex; align-items: flex-end; gap: 4px">
            {col.cover.length === 0 ? (
              <span style="width: 70px; height: 92px; border-radius: 35px 35px 8px 8px; background: #F4F4F2; display: block"></span>
            ) : (
              col.cover.map((img, i) => (
                <span
                  style={`display: block; overflow: hidden; width: ${i === 1 ? 70 : 56}px; height: ${i === 1 ? 92 : 74}px; border-radius: ${i === 1 ? 35 : 28}px ${i === 1 ? 35 : 28}px 8px 8px`}
                >
                  <img src={img} alt="" style="width: 100%; height: 100%; object-fit: cover; display: block" />
                </span>
              ))
            )}
          </div>
          <div style="flex: 1; display: flex; flex-direction: column; gap: 6px; min-width: 0">
            <label for="col-title" class="eyebrow" style="letter-spacing: 0.12em">
              Title
            </label>
            <input id="col-title" name="title" class="input" value={col.title} disabled={!mayEdit} />
            <span style="font-size: 12px; color: #666660">
              Cover is built from the first 3 recipes · discover/
              <input
                name="slug"
                value={col.slug}
                aria-label="Slug"
                disabled={!mayEdit}
                style="border: 0; border-bottom: 1px dashed #BDBDB8; font: inherit; color: #111111; width: 110px; padding: 0; outline: 0"
              />
            </span>
          </div>
        </div>
        <label style="display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: #666660">
          Blurb
          <textarea name="blurb" class="input" rows={2} disabled={!mayEdit}>
            {col.blurb}
          </textarea>
        </label>
        <div class="row" style="gap: 8px">
          {[
            ['Views, 7 days', col.views ? num(col.views) : '—'],
            ['Saves', col.saves ? num(col.saves) : '—'],
            ['Save rate', rate],
            ['Score', col.liveScore === null ? '—' : String(col.liveScore)],
          ].map(([k, v]) => (
            <span style="flex: 1 1 100px; padding: 10px 12px; border-radius: 14px; background: #FAFAF8; display: flex; flex-direction: column; gap: 2px">
              <span style="font-size: 11px; color: #666660">{k}</span>
              <span style="font-size: 17px; font-weight: 600; font-variant-numeric: tabular-nums">{v}</span>
            </span>
          ))}
        </div>
        <fieldset style="border: 0; padding: 0; margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 10px">
          <legend class="eyebrow" style="letter-spacing: 0.12em; margin-bottom: 8px">
            Status
          </legend>
          {STATUSES.map((s) => (
            <label style="display: flex; align-items: center; gap: 6px; font-size: 14px">
              <input type="radio" name="status" value={s} checked={col.status === s} disabled={!mayEdit} />
              {STATUS_LABEL[s]}
            </label>
          ))}
          <label style="display: flex; align-items: center; gap: 6px; font-size: 13px; color: #666660">
            Goes live (UTC)
            <input type="datetime-local" name="publish_at" value={localValue} class="input" style="height: 34px" disabled={!mayEdit} />
          </label>
          <span style="font-size: 13px; color: #666660; width: 100%">{when}</span>
        </fieldset>
        {mayEdit ? (
          <div>
            <button type="submit" class="btn primary">
              Save collection
            </button>
          </div>
        ) : null}
      </form>

      {col.dropped > 0 ? (
        <div class="flash bad">
          {col.dropped} {col.dropped === 1 ? 'recipe' : 'recipes'} removed: hidden or taken down, so no longer shown in this collection.
        </div>
      ) : null}

      <div style="display: flex; flex-direction: column; gap: 6px">
        <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 10px">
          <h3 style="margin: 0; font-size: 15px; font-weight: 600">
            {items.length} {items.length === 1 ? 'recipe' : 'recipes'}
          </h3>
          <span style="font-size: 12px; color: #666660">Order inside the collection · saves from this collection</span>
        </div>
        {items.length === 0 ? <div class="empty">No recipes yet. Add some below.</div> : null}
        {items.map((it, i) => (
          <div style="display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid #F2F2EF">
            <span style="flex: 0 0 20px; font-size: 13px; color: #666660">{i + 1}</span>
            <span style="flex: 0 0 40px; height: 40px; border-radius: 20px; overflow: hidden; background: #F4F4F2; display: block">
              {it.image ? <img src={it.image} alt="" style="width: 100%; height: 100%; object-fit: cover; display: block" /> : null}
            </span>
            <span style="flex: 1; min-width: 0; display: flex; flex-direction: column">
              <span style="font-size: 14px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">{it.title}</span>
              <span style="font-size: 12px; color: #666660">
                {[it.author, it.rcp_id].filter(Boolean).join(' · ')}
              </span>
            </span>
            <span style="font-size: 13px; font-weight: 600; font-variant-numeric: tabular-nums">{it.saves ? num(it.saves) : '—'}</span>
            {mayEdit ? (
              <span style="display: flex; gap: 2px">
                <MoveButton action={`/admin/collections/${col.id}/items/${it.recipe_id}/up`} dir="up" label={`Move ${it.title} up`} />
                <MoveButton action={`/admin/collections/${col.id}/items/${it.recipe_id}/down`} dir="down" label={`Move ${it.title} down`} />
                <MoveButton action={`/admin/collections/${col.id}/items/${it.recipe_id}/remove`} dir="remove" label={`Remove ${it.title} from collection`} />
              </span>
            ) : null}
          </div>
        ))}
      </div>

      {mayEdit ? (
        <div style="display: flex; flex-direction: column; gap: 10px">
          <form method="get" action="/admin/collections" style="display: flex; gap: 8px">
            <input type="hidden" name="id" value={col.id} />
            <input type="search" name="q" value={q} class="input" style="flex: 1" placeholder="Add recipes by title, ID or creator" aria-label="Add recipes" />
            <button type="submit" class="btn">
              Search
            </button>
          </form>
          <span style="font-size: 12px; color: #666660">
            {q.trim() ? `Live, Discover-eligible recipes matching “${q.trim()}”` : 'Suggested from the library, ranked by saves this week'}
          </span>
          <div style="display: flex; flex-wrap: wrap; gap: 8px">
            {found.length === 0 ? <span style="font-size: 13px; color: #666660">Nothing to add.</span> : null}
            {found.map((s) => (
              <form method="post" action={`/admin/collections/${col.id}/items`} style="display: inline">
                <input type="hidden" name="recipe" value={s.rcp_id ?? s.id} />
                <button type="submit" class="btn" style="padding-left: 4px" title={[s.rcp_id, s.author].filter(Boolean).join(' · ')}>
                  <span style="width: 30px; height: 30px; border-radius: 15px; overflow: hidden; background: #F4F4F2; display: block">
                    {s.image ? <img src={s.image} alt="" style="width: 100%; height: 100%; object-fit: cover; display: block" /> : null}
                  </span>
                  + {s.title}
                </button>
              </form>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
