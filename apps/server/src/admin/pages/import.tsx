import { Hono, type Context } from 'hono';
import { raw } from 'hono/html';

import { detectPlatform, parseRecipeUrl } from '@dinnershelf/shared';

import { can, requireScreen, type AdminEnv } from '../auth';
import {
  ACCOUNT_PLATFORMS,
  accountPosts,
  AccountPostsError,
  cleanHandle,
  IMPORT_BATCH,
  type AccountPlatform,
  type AccountPost,
} from '../import-account';
import {
  createJob,
  doNotImport,
  importLink,
  ImportWorker,
  jobDetail,
  knownByLink,
  labelPosts,
  listJobs,
  type JobPost,
  type JobSummary,
  type LabeledPost,
} from '../import-jobs';
import { back, flash, render, type AdminDeps } from '../page';
import { findByRcp, imageOf } from '../recipes-data';
import { C, Card, dateTime, day, num, PageHeader, Pill, Segments } from '../ui';

const PLATFORM_LABEL: Record<AccountPlatform, string> = {
  tiktok: 'TikTok',
  instagram: 'Instagram',
  youtube: 'YouTube',
};
const isPlatform = (p: unknown): p is AccountPlatform => ACCOUNT_PLATFORMS.includes(p as AccountPlatform);
const LABEL: Record<LabeledPost['label'], [string, string]> = {
  new: ['New', 'new'],
  in_library: ['In library', 'live'],
  not_recipe: ['Not a recipe', 'hidden'],
};
const TASK_LABEL: Record<string, string> = {
  queued: 'Waiting',
  parsing: 'Parsing',
  done: 'Parsed',
  skipped: 'Already in library',
  not_recipe: 'Not a recipe',
  failed: 'Failed',
};

/** A4 · Discover import. Pages under /admin/import, the JSON API under /admin/v1. */
export function importRoutes({ db, importDeps, dataDir, fetchCover }: AdminDeps) {
  const env = { db, importDeps, dataDir, fetchCover };
  const worker = new ImportWorker(env);
  worker.resume();

  const r = new Hono<AdminEnv>();
  const see = requireScreen('import');
  const edit = requireScreen('import', 'edit');
  for (const p of [
    '/admin/import',
    '/admin/import/*',
    '/admin/v1/import/*',
    '/admin/v1/import-jobs',
    '/admin/v1/import-jobs/*',
  ]) {
    r.use(p, see);
  }
  r.post('/admin/import/*', edit);
  r.post('/admin/v1/import/*', edit);
  r.post('/admin/v1/import-jobs', edit);

  r.get('/admin/import', async (c) => {
    const mode = c.req.query('mode') === 'link' ? 'link' : 'account';
    const canEdit = can(c.get('admin'), 'import', 'edit');
    const body = mode === 'link' ? linkPanel(c) : await accountPanel(c);
    return render(
      c,
      db,
      'import',
      'Discover import',
      <>
        <PageHeader
          title="Discover"
          italic="import"
          sub="Parse recipes into the shared library. Videos already in the library are skipped by source ID."
          actions={
            <a class="btn secondary" href="/admin/collections">
              Go to collections
            </a>
          }
        />
        {flash(c)}
        <Segments
          label="Mode"
          items={[
            { label: 'Whole account', href: '/admin/import', on: mode === 'account' },
            { label: 'One link', href: '/admin/import?mode=link', on: mode === 'link' },
          ]}
        />
        {canEdit ? body : <p class="empty">Your role can look at imports but not start them.</p>}
        <Card title="Recent import jobs">
          <JobsTable jobs={listJobs(db, 20)} />
        </Card>
      </>,
    );
  });

  function linkPanel(c: Context<AdminEnv>) {
    const rcp = c.req.query('rcp');
    const got = c.req.query('got');
    const row = rcp ? findByRcp(db, rcp) : null;
    return (
      <Card title="One link">
        <form method="post" action="/admin/import/link" style="display: flex; gap: 8px; flex-wrap: wrap">
          <input
            class="input"
            type="url"
            name="url"
            required
            value={c.req.query('url') ?? ''}
            placeholder="https://www.tiktok.com/@creator/video/…"
            aria-label="Post link"
            style="flex: 1 1 320px"
          />
          <button class="btn primary" type="submit">
            Check &amp; parse
          </button>
        </form>
        {row && got === 'known' ? (
          <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap">
            <Cover src={imageOf(row)} />
            <span style="display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 200px">
              <span style={`color: ${C.good}; font-weight: 600; font-size: 13px`}>
                ✓ Already in library · not parsed again
              </span>
              <span style="font-weight: 500">{row.title}</span>
              <span class="muted" style="font-size: 12px">
                <code>{row.rcp_id}</code> · {num(row.save_count)} saves · parsed {day(row.created_at)}
              </span>
            </span>
            <a class="btn secondary" href={`/admin/recipes?id=${encodeURIComponent(row.rcp_id)}`}>
              Open recipe
            </a>
          </div>
        ) : null}
      </Card>
    );
  }

  async function accountPanel(c: Context<AdminEnv>) {
    const platform = isPlatform(c.req.query('platform')) ? (c.req.query('platform') as AccountPlatform) : 'tiktok';
    const rawHandle = c.req.query('handle') ?? '';
    const handle = rawHandle ? cleanHandle(rawHandle) : null;
    const cursor = c.req.query('cursor') ?? null;
    let problem: string | null = null;
    let blocked = false;
    let page: { posts: LabeledPost[]; nextCursor: string | null } | null = null;
    if (rawHandle && !handle) problem = 'That doesn’t look like an account handle.';
    else if (handle && doNotImport(db, platform, handle)) blocked = true;
    else if (handle) {
      try {
        const got = await accountPosts(platform, handle, cursor);
        page = { posts: labelPosts(db, got.posts), nextCursor: got.nextCursor };
      } catch (err) {
        if (!(err instanceof AccountPostsError)) throw err;
        problem = err.message;
      }
    }
    const counts = page
      ? {
          new: page.posts.filter((p) => p.label === 'new').length,
          in_library: page.posts.filter((p) => p.label === 'in_library').length,
          not_recipe: page.posts.filter((p) => p.label === 'not_recipe').length,
        }
      : null;
    return (
      <>
        <Card title="Whole account">
          <form
            method="get"
            action="/admin/import"
            style="display: flex; gap: 14px; flex-wrap: wrap; align-items: flex-end"
          >
            <fieldset style="border: 0; padding: 0; margin: 0; display: flex; gap: 6px; flex-wrap: wrap">
              <legend class="muted" style="font-size: 12px; padding: 0 0 4px">
                Platform
              </legend>
              {ACCOUNT_PLATFORMS.map((p) => (
                <label class="seg" style="display: inline-flex; gap: 6px; align-items: center; cursor: pointer">
                  <input type="radio" name="platform" value={p} checked={p === platform} />
                  {PLATFORM_LABEL[p]}
                </label>
              ))}
            </fieldset>
            <label style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #666660; flex: 1 1 220px">
              Account
              <input class="input" name="handle" value={rawHandle} placeholder="@cookwithmaya" required />
            </label>
            <span style="display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #666660">
              Posts
              <span class="input" style="background: #FAFAF8">
                Latest {IMPORT_BATCH}
              </span>
            </span>
            <button class="btn primary" type="submit">
              Fetch posts
            </button>
          </form>
          <span class="muted" style="font-size: 12px">
            {IMPORT_BATCH} at a time keeps us inside platform limits and the parsing cost predictable.
          </span>
        </Card>
        {blocked ? (
          <div class="flash bad" role="alert">
            @{handle} on {PLATFORM_LABEL[platform]} asked us not to import their posts. Nothing was fetched.
          </div>
        ) : null}
        {problem ? (
          <div class="flash bad" role="alert">
            {problem}
          </div>
        ) : null}
        {page && counts ? (
          page.posts.length ? (
            <form method="post" action="/admin/import/jobs" class="card" style="gap: 14px">
              <input type="hidden" name="platform" value={platform} />
              <input type="hidden" name="handle" value={handle ?? ''} />
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap">
                <span style="font-size: 14px">
                  <b>@{handle}</b> · {num(counts.new)} new · {num(counts.in_library)} already in library ·{' '}
                  {num(counts.not_recipe)} not a recipe
                </span>
                <span style="display: flex; gap: 8px">
                  <button
                    class="btn secondary"
                    type="button"
                    onclick="document.querySelectorAll('input[name=post]:not(:disabled)').forEach(b=>b.checked=true);importCount()"
                  >
                    Select all
                  </button>
                  <button class="btn primary" type="submit" id="parseBtn">
                    Parse {counts.new} selected
                  </button>
                </span>
              </div>
              <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px">
                {page.posts.map((p) => (
                  <PostTile p={p} />
                ))}
              </div>
              {page.nextCursor ? (
                <a
                  class="btn secondary"
                  style="align-self: flex-start"
                  href={`/admin/import?${new URLSearchParams({ platform, handle: handle ?? '', cursor: page.nextCursor })}`}
                >
                  Load next {IMPORT_BATCH}
                </a>
              ) : (
                <span class="muted" style="font-size: 12px">
                  That’s all the posts we can see.
                </span>
              )}
              {raw(`<script>
function importCount(){var n=document.querySelectorAll('input[name=post]:checked').length;var b=document.getElementById('parseBtn');b.textContent='Parse '+n+' selected';b.disabled=n===0}
document.querySelectorAll('input[name=post]').forEach(function(b){b.addEventListener('change',importCount)});importCount();
</script>`)}
            </form>
          ) : (
            <p class="empty">No posts on this page.</p>
          )
        ) : null}
      </>
    );
  }

  // ---------- Form posts ----------

  r.post('/admin/import/link', async (c) => {
    const url = String((await c.req.parseBody()).url ?? '').trim();
    let parsed: URL;
    try {
      parsed = parseRecipeUrl(url);
    } catch (err) {
      return back(c, `/admin/import?mode=link&url=${encodeURIComponent(url)}`, { err: (err as Error).message });
    }
    const known = knownByLink(db, url);
    if (known) {
      return back(
        c,
        `/admin/import?mode=link&got=known&rcp=${encodeURIComponent(known.rcpId)}&url=${encodeURIComponent(url)}`,
        {},
      );
    }
    const id = createJob(db, c.get('admin'), {
      mode: 'link',
      platform: detectPlatform(parsed),
      handle: null,
      posts: [{ url: parsed.href }],
    });
    worker.enqueueJob(id);
    return back(c, `/admin/import/jobs/${id}`, { ok: 'New link: parsing it now' });
  });

  r.post('/admin/import/jobs', async (c) => {
    const f = await c.req.parseBody({ all: true });
    const platform = String(f.platform ?? '');
    const handle = cleanHandle(String(f.handle ?? ''));
    const picked = ([] as unknown[]).concat(f.post ?? []).map(String);
    const back0 = `/admin/import?${new URLSearchParams({ platform, handle: handle ?? '' })}`;
    if (!isPlatform(platform) || !handle)
      return back(c, '/admin/import', { err: 'Pick a platform and an account first' });
    if (doNotImport(db, platform, handle))
      return back(c, back0, { err: `@${handle} asked us not to import their posts` });
    const posts = picked.flatMap((v): JobPost[] => {
      try {
        const p = JSON.parse(v) as JobPost;
        return typeof p.url === 'string' ? [p] : [];
      } catch {
        return [];
      }
    });
    if (!posts.length) return back(c, back0, { err: 'Select at least one post' });
    if (posts.length > IMPORT_BATCH) return back(c, back0, { err: `At most ${IMPORT_BATCH} posts at a time` });
    const id = createJob(db, c.get('admin'), { mode: 'account', platform, handle, posts });
    worker.enqueueJob(id);
    return back(c, `/admin/import/jobs/${id}`, {
      ok: `Parsing ${posts.length} ${posts.length === 1 ? 'post' : 'posts'}`,
    });
  });

  // ---------- Job progress ----------

  r.get('/admin/import/jobs/:id', (c) => {
    const job = jobDetail(db, c.req.param('id'));
    if (!job) return c.notFound();
    const finished = job.posts - job.pending;
    return render(
      c,
      db,
      'import',
      'Import job',
      <>
        <PageHeader
          title="Import"
          italic="job"
          sub={`${sourceOf(job)} · started ${dateTime(job.createdAt)} UTC${job.by ? ` by ${job.by}` : ''}`}
          actions={
            <a class="btn secondary" href="/admin/import">
              Back to import
            </a>
          }
        />
        {flash(c)}
        <section class="card" style="gap: 10px">
          <span style="display: flex; justify-content: space-between; font-size: 14px">
            <span id="jobLine">
              {num(finished)} of {num(job.posts)} done · {num(job.parsed)} parsed · {num(job.skipped)} already in
              library · {num(job.notRecipe)} not a recipe · {num(job.failed)} failed
            </span>
            <span id="jobStatus">
              <Pill
                status={job.status === 'done' ? 'done' : 'running'}
                label={job.status === 'done' ? 'Finished' : 'Running'}
              />
            </span>
          </span>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={job.posts}
            aria-valuenow={finished}
            style="height: 8px; border-radius: 4px; background: #F4F4F2; overflow: hidden"
          >
            <div
              id="jobBar"
              style={`height: 100%; width: ${job.posts ? (finished / job.posts) * 100 : 100}%; background: ${C.accent}; transition: width .3s`}
            ></div>
          </div>
        </section>
        <section class="card" style="overflow-x: auto">
          <table class="t">
            <thead>
              <tr>
                <th>Post</th>
                <th>Status</th>
                <th>Recipe</th>
                <th class="num">Tries</th>
              </tr>
            </thead>
            <tbody>
              {job.tasks.map((t) => (
                <tr data-task={t.id}>
                  <td style="max-width: 420px">
                    <a
                      href={t.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      style="display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap"
                    >
                      {t.caption?.trim() || t.url}
                    </a>
                    <span class="muted" data-f="error" style="font-size: 12px">
                      {t.status === 'done' || t.status === 'skipped' ? '' : (t.error ?? '')}
                    </span>
                  </td>
                  <td data-f="status">
                    <Pill status={t.status} label={TASK_LABEL[t.status]} />
                  </td>
                  <td data-f="rcp">
                    {t.rcp_id ? <a href={`/admin/recipes?id=${encodeURIComponent(t.rcp_id)}`}>{t.rcp_id}</a> : '—'}
                  </td>
                  <td class="num" data-f="attempts">
                    {t.attempts}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        {job.pending
          ? raw(`<script>
(function(){
var L=${JSON.stringify(TASK_LABEL)};
function esc(s){return String(s).replace(/[&<>"']/g,function(ch){return '&#'+ch.charCodeAt(0)+';'})}
function tick(){fetch('/admin/v1/import-jobs/${job.id}',{credentials:'same-origin'}).then(function(r){return r.json()}).then(function(d){
var j=d.job;if(!j)return;var done=j.posts-j.pending;
document.getElementById('jobBar').style.width=(j.posts?done/j.posts*100:100)+'%';
document.getElementById('jobLine').textContent=done+' of '+j.posts+' done · '+j.parsed+' parsed · '+j.skipped+' already in library · '+j.notRecipe+' not a recipe · '+j.failed+' failed';
j.tasks.forEach(function(t){var row=document.querySelector('tr[data-task="'+t.id+'"]');if(!row)return;
row.querySelector('[data-f=status]').innerHTML='<span class="pill">'+esc(L[t.status]||t.status)+'</span>';
row.querySelector('[data-f=rcp]').innerHTML=t.rcpId?'<a href="/admin/recipes?id='+encodeURIComponent(t.rcpId)+'">'+esc(t.rcpId)+'</a>':'—';
row.querySelector('[data-f=attempts]').textContent=t.attempts;
row.querySelector('[data-f=error]').textContent=(t.status==='done'||t.status==='skipped')?'':(t.error||'');});
if(j.pending>0)setTimeout(tick,2000);else location.reload();
}).catch(function(){setTimeout(tick,4000)})}
setTimeout(tick,2000);
})();
</script>`)
          : null}
      </>,
    );
  });

  // ---------- JSON API ----------

  r.post('/admin/v1/import/resolve', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { url?: unknown } | null;
    if (typeof body?.url !== 'string') return c.json({ ok: false, error: 'invalid', message: 'Send { url }' }, 400);
    const out = await importLink(env, c.get('admin'), body.url);
    if (out.kind === 'invalid') return c.json({ ok: false, error: 'invalid', message: out.message }, 400);
    if (out.kind === 'error') return c.json({ ok: false, error: out.error, message: out.message }, 502);
    if (out.kind === 'not_recipe') return c.json({ ok: true, result: 'not_recipe', message: out.message });
    return c.json({ ok: true, result: out.kind, parsed: out.kind !== 'known', recipe: out.recipe });
  });

  r.get('/admin/v1/import/accounts/:platform/:handle/posts', async (c) => {
    const platform = c.req.param('platform');
    const handle = cleanHandle(c.req.param('handle'));
    if (!isPlatform(platform) || !handle) return c.json({ ok: false, error: 'invalid' }, 400);
    if (doNotImport(db, platform, handle)) {
      return c.json(
        { ok: false, error: 'do_not_import', message: `@${handle} asked us not to import their posts` },
        409,
      );
    }
    try {
      const page = await accountPosts(platform, handle, c.req.query('cursor') ?? null);
      return c.json({ ok: true, posts: labelPosts(db, page.posts), nextCursor: page.nextCursor });
    } catch (err) {
      if (err instanceof AccountPostsError)
        return c.json({ ok: false, error: 'listing_failed', message: err.message }, 502);
      throw err;
    }
  });

  r.post('/admin/v1/import-jobs', async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      platform?: unknown;
      handle?: unknown;
      cursor?: unknown;
      post_ids?: unknown;
      posts?: unknown;
      urls?: unknown;
    } | null;
    if (!body) return c.json({ ok: false, error: 'invalid' }, 400);
    const platform = isPlatform(body.platform) ? body.platform : null;
    const handle = typeof body.handle === 'string' ? cleanHandle(body.handle) : null;
    if (platform && handle && doNotImport(db, platform, handle)) {
      return c.json(
        { ok: false, error: 'do_not_import', message: `@${handle} asked us not to import their posts` },
        409,
      );
    }
    let posts: JobPost[] = [];
    if (Array.isArray(body.posts)) {
      posts = (body.posts as JobPost[]).filter((p) => p && typeof p.url === 'string');
    } else if (Array.isArray(body.urls)) {
      posts = (body.urls as unknown[]).filter((u): u is string => typeof u === 'string').map((url) => ({ url }));
    } else if (Array.isArray(body.post_ids)) {
      // Ids from a listing page: list that page again to get their links.
      if (!platform || !handle)
        return c.json({ ok: false, error: 'invalid', message: 'post_ids need platform and handle' }, 400);
      const ids = new Set((body.post_ids as unknown[]).map(String));
      let page: AccountPost[];
      try {
        page = (await accountPosts(platform, handle, typeof body.cursor === 'string' ? body.cursor : null)).posts;
      } catch (err) {
        if (err instanceof AccountPostsError)
          return c.json({ ok: false, error: 'listing_failed', message: err.message }, 502);
        throw err;
      }
      posts = page
        .filter((p) => ids.has(p.id))
        .map((p) => ({ url: p.url, id: p.id, caption: p.caption, thumbnailUrl: p.thumbnailUrl }));
    }
    if (!posts.length) return c.json({ ok: false, error: 'invalid', message: 'No posts to parse' }, 400);
    if (posts.length > IMPORT_BATCH) {
      return c.json({ ok: false, error: 'too_many', message: `At most ${IMPORT_BATCH} posts at a time` }, 400);
    }
    const id = createJob(db, c.get('admin'), {
      mode: platform && handle ? 'account' : 'link',
      platform,
      handle,
      posts,
    });
    worker.enqueueJob(id);
    return c.json({ ok: true, job: jobJson(id) }, 201);
  });

  const jobJson = (id: string) => {
    const j = jobDetail(db, id);
    if (!j) return null;
    const { tasks, ...summary } = j;
    return {
      ...summary,
      tasks: tasks.map((t) => ({
        id: t.id,
        postId: t.post_id,
        url: t.url,
        status: t.status,
        rcpId: t.rcp_id,
        error: t.error,
        attempts: t.attempts,
      })),
    };
  };
  r.get('/admin/v1/import-jobs', (c) =>
    c.json({ ok: true, jobs: listJobs(db, Math.min(100, Number(c.req.query('limit') ?? 20) || 20)) }),
  );
  r.get('/admin/v1/import-jobs/:id', (c) => {
    const job = jobJson(c.req.param('id'));
    return job ? c.json({ ok: true, job }) : c.json({ ok: false, error: 'not_found' }, 404);
  });

  return r;
}

const sourceOf = (j: JobSummary) =>
  j.handle
    ? `@${j.handle} · ${PLATFORM_LABEL[j.platform as AccountPlatform] ?? j.platform}`
    : `One link · ${j.platform ?? ''}`;

function JobsTable({ jobs }: { jobs: JobSummary[] }) {
  if (!jobs.length) return <p class="empty">No imports yet.</p>;
  return (
    <div style="overflow-x: auto">
      <table class="t">
        <thead>
          <tr>
            <th>Source</th>
            <th>Started</th>
            <th class="num">Posts</th>
            <th class="num">Parsed</th>
            <th class="num">Skipped · in library</th>
            <th class="num">Not a recipe</th>
            <th class="num">Failed</th>
            <th>By</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((j) => (
            <tr>
              <td>
                <a href={`/admin/import/jobs/${j.id}`}>{sourceOf(j)}</a>
                {j.pending ? (
                  <span class="muted" style="font-size: 12px">
                    {' '}
                    · {j.pending} to go
                  </span>
                ) : null}
              </td>
              <td class="muted" style="white-space: nowrap">
                {dateTime(j.createdAt)}
              </td>
              <td class="num">{num(j.posts)}</td>
              <td class="num">{num(j.parsed)}</td>
              <td class="num">{num(j.skipped)}</td>
              <td class="num">{num(j.notRecipe)}</td>
              <td class="num">{num(j.failed)}</td>
              <td class="muted">{j.by ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const Cover = ({ src }: { src: string | null }) =>
  src ? (
    <img
      src={src}
      alt=""
      width={56}
      height={56}
      style="width: 56px; height: 56px; border-radius: 14px; object-fit: cover; background: #F4F4F2"
    />
  ) : null;

function PostTile({ p }: { p: LabeledPost }) {
  const [label, tone] = LABEL[p.label];
  const value = JSON.stringify({
    url: p.url,
    id: p.id,
    caption: p.caption.slice(0, 500),
    thumbnailUrl: p.thumbnailUrl,
  });
  return (
    <label
      style={`display: flex; flex-direction: column; gap: 6px; padding: 8px; border-radius: 16px; border: 1px solid #E0E0DC; cursor: ${p.label === 'in_library' ? 'default' : 'pointer'}; ${p.label === 'in_library' ? 'opacity: .7' : ''}`}
    >
      <span style="position: relative; display: block; aspect-ratio: 9 / 12; border-radius: 12px; overflow: hidden; background: #F4F4F2">
        {p.thumbnailUrl ? (
          <img
            src={p.thumbnailUrl}
            alt=""
            loading="lazy"
            referrerpolicy="no-referrer"
            style="width: 100%; height: 100%; object-fit: cover"
          />
        ) : null}
        <input
          type="checkbox"
          name="post"
          value={value}
          checked={p.label === 'new'}
          disabled={p.label === 'in_library'}
          aria-label={`Parse ${p.caption.slice(0, 60) || p.url}`}
          style="position: absolute; top: 8px; left: 8px; width: 18px; height: 18px"
        />
      </span>
      <span style="font-size: 12px; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden">
        {p.caption || p.url}
      </span>
      <span style="display: flex; justify-content: space-between; align-items: center; gap: 6px">
        <span class="muted" style="font-size: 11px">
          {p.postedAt ? day(p.postedAt) : ''}
        </span>
        <Pill status={tone} label={label} />
      </span>
      {p.rcpId ? (
        <a href={`/admin/recipes?id=${encodeURIComponent(p.rcpId)}`} style="font-size: 11px">
          {p.rcpId}
        </a>
      ) : null}
    </label>
  );
}
