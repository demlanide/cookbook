import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useAccountPosts, looksLikeNoRecipe, type AccountPost, type AccountPosts } from './import-account';
import { workerDefaults } from './import-jobs';
import { MARK, adminKit, untilJobDone } from './recipes-testkit';

const TT = (id: string) => `https://www.tiktok.com/@cookwithmaya/video/${id}`;

const post = (id: string, caption: string): AccountPost => ({
  id,
  url: TT(id),
  caption,
  thumbnailUrl: `https://cdn.example/${id}.jpg`,
  durationSeconds: 40,
  postedAt: '2026-10-30T12:00:00.000Z',
});

beforeEach(() => {
  workerDefaults.pauseMs = 1;
});
afterEach(() => {
  useAccountPosts(null);
  delete workerDefaults.pauseMs;
});

describe('A4 one link', () => {
  it('parses a new link into Needs review as an admin import, and answers a known one without parsing', async () => {
    const k = adminKit();
    k.posts.set(TT('111'), { caption: `Gochujang Salmon ${MARK}` });
    const owner = await k.as('owner');

    const res = await owner.post('/admin/import/link', { url: `${TT('111')}?is_from_webapp=1` });
    const to = res.headers.get('location') ?? '';
    expect(to).toMatch(/^\/admin\/import\/jobs\/[\w-]+/);
    const jobId = to.split('/').pop()!.split('?')[0];
    const job = await untilJobDone(owner.get, jobId);
    expect(job.tasks.map((t) => t.status)).toEqual(['done']);
    const rcp = job.tasks[0].rcpId!;
    const row = k.db
      .prepare('SELECT status, created_via, discover_eligible FROM discover_recipes WHERE rcp_id = ?')
      .get(rcp);
    expect(row).toEqual({ status: 'needs_review', created_via: 'admin_import', discover_eligible: 1 });

    // The same post by another spelling: no parsing, its rcp_id.
    const again = await owner.post('/admin/import/link', { url: 'https://m.tiktok.com/@cookwithmaya/video/111' });
    expect(again.headers.get('location')).toContain(`got=known&rcp=${rcp}`);
    const page = await (await owner.get(again.headers.get('location')!)).text();
    expect(page).toContain('Already in library · not parsed again');
    expect(page).toContain(rcp);
    const resolved = (await (await owner.json('POST', '/admin/v1/import/resolve', { url: TT('111') })).json()) as {
      result: string;
      parsed: boolean;
      recipe: { rcpId: string };
    };
    expect([resolved.result, resolved.parsed, resolved.recipe.rcpId]).toEqual(['known', false, rcp]);
    expect(k.reads.get(TT('111'))).toBe(1);
  });

  it('turns away what isn’t a link, and says when there is no recipe', async () => {
    const k = adminKit();
    k.posts.set(TT('333'), { caption: 'Day in my life' });
    const owner = await k.as('owner');
    expect((await owner.post('/admin/import/link', { url: 'not a link' })).headers.get('location')).toContain('err=');
    const res = await owner.json('POST', '/admin/v1/import/resolve', { url: TT('333') });
    expect(((await res.json()) as { result: string }).result).toBe('not_recipe');
    expect((await owner.json('POST', '/admin/v1/import/resolve', { url: 'nope' })).status).toBe(400);
  });
});

describe('A4 whole account', () => {
  it('labels posts In library / Not a recipe / New, preselects new ones, and pages with a cursor', async () => {
    const k = adminKit();
    k.posts.set(TT('111'), { caption: `Gochujang Salmon ${MARK}` });
    const owner = await k.as('owner');
    await owner.json('POST', '/admin/v1/import/resolve', { url: TT('111') });

    const seen: (string | null)[] = [];
    const fake: AccountPosts = async (platform, handle, cursor) => {
      seen.push(`${platform}/${handle}/${cursor}`);
      return cursor
        ? { posts: [post('555', 'Crispy rice salad, full recipe below')], nextCursor: null }
        : {
            posts: [
              post('111', 'Gochujang salmon in 20 minutes'),
              post('222', 'GRWM for date night'),
              post('333', 'One-pan lemon chicken orzo. Ingredients: 2 chicken thighs, 1 cup orzo…'),
            ],
            nextCursor: '25',
          };
    };
    useAccountPosts(fake);

    const api = (await (await owner.get('/admin/v1/import/accounts/tiktok/@CookWithMaya/posts')).json()) as {
      posts: { id: string; label: string; rcpId: string | null }[];
      nextCursor: string | null;
    };
    expect(api.posts.map((p) => [p.id, p.label])).toEqual([
      ['111', 'in_library'],
      ['222', 'not_recipe'],
      ['333', 'new'],
    ]);
    expect(api.posts[0].rcpId).toMatch(/^rcp_/);
    expect(api.nextCursor).toBe('25');

    const html = await (await owner.get('/admin/import?platform=tiktok&handle=cookwithmaya')).text();
    expect(html).toContain('1 new · 1 already in library · 1 not a recipe');
    expect(html).toContain('Parse 1 selected');
    expect(html).toContain('Load next 25');
    expect(html).toContain('cursor=25');
    // Only the new post is ticked; the one in the library can't be.
    expect(
      html.match(/<input type="checkbox"[^>]*>/g)!.map((b) => [b.includes('checked'), b.includes('disabled')]),
    ).toEqual([
      [false, true],
      [false, false],
      [true, false],
    ]);
    const next = (await (await owner.get('/admin/v1/import/accounts/tiktok/cookwithmaya/posts?cursor=25')).json()) as {
      posts: { id: string }[];
      nextCursor: string | null;
    };
    expect([next.posts.map((p) => p.id), next.nextCursor]).toEqual([['555'], null]);
    expect(seen).toEqual(['tiktok/cookwithmaya/null', 'tiktok/cookwithmaya/null', 'tiktok/cookwithmaya/25']);
  });

  it('won’t fetch or import a creator who asked not to be imported', async () => {
    const k = adminKit();
    k.db
      .prepare(
        `INSERT INTO creators (platform, handle, do_not_import, created_at) VALUES ('tiktok', '@cookwithmaya', 1, ?)`,
      )
      .run(new Date().toISOString());
    let calls = 0;
    useAccountPosts(async () => {
      calls++;
      return { posts: [], nextCursor: null };
    });
    const owner = await k.as('owner');
    const html = await (await owner.get('/admin/import?platform=tiktok&handle=cookwithmaya')).text();
    expect(html).toContain('asked us not to import');
    expect((await owner.get('/admin/v1/import/accounts/tiktok/cookwithmaya/posts')).status).toBe(409);
    const job = await owner.json('POST', '/admin/v1/import-jobs', {
      platform: 'tiktok',
      handle: 'cookwithmaya',
      posts: [{ url: TT('1') }],
    });
    expect(job.status).toBe(409);
    const form = await owner.post('/admin/import/jobs', {
      platform: 'tiktok',
      handle: 'cookwithmaya',
      post: JSON.stringify({ url: TT('1') }),
    });
    expect(form.headers.get('location')).toContain('err=');
    expect(calls).toBe(0);
    expect((k.db.prepare('SELECT count(*) AS n FROM import_jobs').get() as { n: number }).n).toBe(0);
  });

  it('runs a job: retries a flaky post, gives up on a broken one, and the rest still finish', async () => {
    const k = adminKit();
    k.posts.set(TT('1'), { caption: `Salmon bowls ${MARK}` });
    k.posts.set(TT('2'), { caption: `Lemon pasta ${MARK}`, failTimes: 1 });
    k.posts.set(TT('3'), { caption: 'never answers', failTimes: 99 });
    k.posts.set(TT('4'), { caption: 'Studio tour' });
    k.posts.set(TT('5'), { caption: `Miso soup ${MARK}` });
    const owner = await k.as('owner');
    await owner.json('POST', '/admin/v1/import/resolve', { url: TT('5') });

    const form = await owner.post('/admin/import/jobs', {
      platform: 'tiktok',
      handle: '@cookwithmaya',
      post: ['1', '2', '3', '4', '5'].map((id) =>
        JSON.stringify({ url: TT(id), id, caption: `post ${id}`, thumbnailUrl: null }),
      ),
    });
    const jobId = (form.headers.get('location') ?? '').split('/').pop()!.split('?')[0];
    const job = await untilJobDone(owner.get, jobId);
    expect(job.tasks.map((t) => [t.url.split('/').pop(), t.status, t.attempts])).toEqual([
      ['1', 'done', 1],
      ['2', 'done', 2],
      ['3', 'failed', 3],
      ['4', 'not_recipe', 1],
      ['5', 'skipped', 1],
    ]);
    expect(job.tasks[2].error).toBe('platform hiccup');
    expect(job.status).toBe('done');
    expect([job.parsed, job.skipped, job.notRecipe, job.failed]).toEqual([2, 1, 1, 1]);
    expect(k.maxRunning()).toBeLessThanOrEqual(2);

    const jobs = (await (await owner.get('/admin/v1/import-jobs')).json()) as {
      jobs: { id: string; handle: string }[];
    };
    expect(jobs.jobs[0]).toMatchObject({ id: jobId, handle: 'cookwithmaya' });
    const page = await (await owner.get('/admin/import')).text();
    expect(page).toContain('Recent import jobs');
    expect(page).toContain(`/admin/import/jobs/${jobId}`);
    const progress = await (await owner.get(`/admin/import/jobs/${jobId}`)).text();
    expect(progress).toContain('5 of 5 done');
  });

  it('starts a job from post ids of a listing page, at most 25 at a time, two per platform at once', async () => {
    const k = adminKit();
    const ids = Array.from({ length: 6 }, (_, i) => String(100 + i));
    for (const id of ids) k.posts.set(TT(id), { caption: `Dish ${id} ${MARK}`, delayMs: 15 });
    useAccountPosts(async () => ({ posts: ids.map((id) => post(id, `Dish ${id} recipe`)), nextCursor: null }));
    const editor = await k.as('editor');
    const res = await editor.json('POST', '/admin/v1/import-jobs', {
      platform: 'tiktok',
      handle: 'cookwithmaya',
      post_ids: ids.slice(0, 5),
    });
    expect(res.status).toBe(201);
    const { job } = (await res.json()) as { job: { id: string; posts: number } };
    expect(job.posts).toBe(5);
    const done = await untilJobDone(editor.get, job.id);
    expect(done.tasks.every((t) => t.status === 'done')).toBe(true);
    expect(k.maxRunning()).toBe(2);

    const tooMany = Array.from({ length: 26 }, (_, i) => ({ url: TT(String(900 + i)) }));
    expect((await editor.json('POST', '/admin/v1/import-jobs', { posts: tooMany })).status).toBe(400);
  });

  it('progress page polls the job every 2 seconds while it runs', async () => {
    const k = adminKit();
    k.posts.set(TT('7'), { caption: `Slow dish ${MARK}`, delayMs: 200 });
    const owner = await k.as('owner');
    const res = await owner.post('/admin/import/link', { url: TT('7') });
    const to = res.headers.get('location')!;
    const html = await (await owner.get(to)).text();
    expect(html).toContain(`/admin/v1/import-jobs/`);
    expect(html).toContain('setTimeout(tick,2000)');
    await untilJobDone(owner.get, to.split('/').pop()!.split('?')[0]);
  });
});

describe('A4 roles', () => {
  it('lets Editors and Owners import; Support and Analysts can’t open it', async () => {
    const k = adminKit();
    k.posts.set(TT('1'), { caption: `Salmon ${MARK}` });
    for (const role of ['support', 'analyst'] as const) {
      const who = await k.as(role);
      expect((await who.get('/admin/import')).status).toBe(403);
      expect((await who.post('/admin/import/link', { url: TT('1') })).status).toBe(403);
      expect((await who.json('POST', '/admin/v1/import/resolve', { url: TT('1') })).status).toBe(403);
      expect((await who.json('POST', '/admin/v1/import-jobs', { posts: [{ url: TT('1') }] })).status).toBe(403);
      expect((await who.get('/admin/v1/import-jobs')).status).toBe(403);
    }
    const editor = await k.as('editor');
    expect((await editor.get('/admin/import')).status).toBe(200);
    expect(k.reads.get(TT('1'))).toBeUndefined();
  });
});

describe('caption heuristic', () => {
  it.each([
    ['Gochujang salmon, 20 minutes', false],
    ['GRWM for date night', true],
    ['Kitchen tour!! finally done', true],
    ['', false],
    [
      'Not sure what to call this one but it was so good and everyone asked me to post it so here it is, enjoy and tag me if you make it at home with friends',
      false,
    ],
  ])('%s → not a recipe: %s', (caption, expected) => {
    expect(looksLikeNoRecipe(caption)).toBe(expected);
  });
});
