/**
 * Every way a recipe link can arrive, and every way it can go wrong, against a fake internet and
 * a fake model. The fake model "finds" a recipe only when the text or video it is shown contains
 * the marker RECIPE, so each case proves which source the recipe really came from.
 *
 * Real links against the real services: import.live.test.ts (DS_LIVE=1).
 */
import { describe, expect, it, vi } from 'vitest';

import { detectPlatform, parseRecipeUrl, type ImportResponse } from '@dinnershelf/shared';

import { createApp } from '../app';
import { openDb } from '../db';
import { linkKey } from '../import-cache';
import { toDraftParts, type Extraction, type ExtractInput } from './extract';
import { MediaError, mediaErrorKind, type PostInfo } from './media';
import { importRecipe, type ImportDeps } from './pipeline';
import { FetchError } from './website';

const MARK = 'RECIPE';

const recipe = (title: string): Extraction => ({
  status: 'recipe',
  creditedTo: null,
  title,
  servings: 2,
  totalMinutes: 25,
  ingredients: [
    { name: 'Salmon fillets', englishName: 'Salmon fillets', quantity: 2, unit: '', estimated: false },
    { name: 'Rice', englishName: 'Rice', quantity: 1, unit: 'cup', estimated: false },
  ],
  steps: [{ text: 'Cook it.', timerSeconds: 600, timerLabel: 'Rice' }],
  nutritionPerServing: { kcal: 540, protein: 38, carbs: 52, fat: 19, fiber: null, sodium: null },
});

/** The model: a recipe when it sees the marker, otherwise nothing (but a guess at the dish name). */
const fakeModel = vi.fn(async (input: ExtractInput): Promise<Extraction> => {
  const seen = [...input.texts.map((t) => t.body), ...(input.frames ?? [])].join('\n');
  const where = input.texts.map((t) => t.label).join('+') + (input.frames?.length ? '+frames' : '');
  return seen.includes(MARK)
    ? recipe(`from ${where}`)
    : { ...recipe('Gochujang Salmon'), status: 'no_recipe', ingredients: [], steps: [] };
});

type Page = string | FetchError;

type World = {
  post?: Partial<PostInfo> | MediaError | Error;
  video?: { transcript: string; frames: string[] } | MediaError;
  pages?: Record<string, Page>;
  model?: ImportDeps['extract'];
};

function world(w: World = {}) {
  const deps: ImportDeps = {
    fetchPage: vi.fn(async (url: URL) => {
      const page = w.pages?.[url.href];
      if (page === undefined) throw new FetchError(`404 ${url.href}`, 'not_found');
      if (page instanceof FetchError) throw page;
      return page;
    }),
    getPostInfo: vi.fn(async () => {
      if (w.post instanceof Error) throw w.post;
      return {
        caption: '',
        title: null,
        author: '@cookwithmaya',
        thumbnailUrl: 'https://cdn.example/post.jpg',
        durationSeconds: 45,
        ...w.post,
      };
    }),
    readVideo: vi.fn(async () => {
      if (w.video instanceof Error) throw w.video;
      return w.video ?? { transcript: 'no amounts said', frames: ['FRAME'] };
    }),
    extract: vi.fn(w.model ?? fakeModel),
  };
  return deps;
}

const ok = (r: ImportResponse) => {
  if (!r.ok) throw new Error(`expected a recipe, got ${r.error}: ${r.message}`);
  return r;
};

const jsonLd = (name: string, extra = '') =>
  `<html><head><title>${name}</title>${extra}</head><body><script type="application/ld+json">` +
  `{"@type":"Recipe","name":"${name} ${MARK}","recipeIngredient":["2 salmon fillets"]}</script></body></html>`;

const TIKTOK = 'https://www.tiktok.com/@cookwithmaya/video/7341';

describe('what people paste', () => {
  it.each([
    [
      'share text with emoji and tracking',
      'So good 🔥 https://www.tiktok.com/@maya/video/123?is_from_webapp=1&_r=1 😍',
      'tiktok',
      'https://www.tiktok.com/@maya/video/123',
    ],
    ['TikTok short link', 'https://vm.tiktok.com/ZM6abc/', 'tiktok', 'https://vm.tiktok.com/ZM6abc/'],
    ['TikTok app short link', 'https://vt.tiktok.com/ZS9xyz/', 'tiktok', 'https://vt.tiktok.com/ZS9xyz/'],
    ['TikTok mobile web', 'https://m.tiktok.com/v/7341.html', 'tiktok', 'https://m.tiktok.com/v/7341.html'],
    [
      'Instagram reel with igsh',
      'https://www.instagram.com/reel/C4x9/?igsh=MWQ1',
      'instagram',
      'https://www.instagram.com/reel/C4x9/',
    ],
    ['Instagram post without www', 'instagram.com/p/C4x9', 'instagram', 'https://instagram.com/p/C4x9'],
    ['Instagram IGTV', 'https://www.instagram.com/tv/C4x9/', 'instagram', 'https://www.instagram.com/tv/C4x9/'],
    ['YouTube share link', 'https://youtu.be/dQw4w9WgXcQ?si=abc', 'youtube', 'https://youtu.be/dQw4w9WgXcQ'],
    [
      'YouTube Shorts',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      'youtube',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ',
    ],
    [
      'YouTube mobile with feature',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=share',
      'youtube',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=share',
    ],
    ['Pinterest short link', 'https://pin.it/1a2b3c', 'pinterest', 'https://pin.it/1a2b3c'],
    ['Pinterest pin', 'https://www.pinterest.com/pin/123456/', 'pinterest', 'https://www.pinterest.com/pin/123456/'],
    ['bare domain', 'budgetbytes.com/salmon', 'website', 'https://budgetbytes.com/salmon'],
    ['shouting http', 'HTTP://WWW.Example.COM/Recipe/', 'website', 'https://www.example.com/Recipe/'],
    ['link closed by punctuation', '(see https://example.com/recipe).', 'website', 'https://example.com/recipe'],
    ['meaningful query kept', 'https://site.com/r?utm_source=x&id=5', 'website', 'https://site.com/r?id=5'],
  ])('%s', (_, input, platform, href) => {
    const url = parseRecipeUrl(input);
    expect(url.href).toBe(href);
    expect(detectPlatform(url)).toBe(platform);
  });

  it.each([
    ['nothing', ''],
    ['spaces', '   '],
    ['words', 'gochujang salmon bowl'],
    ['a word with no dot', 'intranet'],
    ['localhost', 'http://localhost:8080/x'],
    ['home router', 'http://192.168.1.1/'],
    ['private network', 'http://10.0.0.5/recipes'],
    ['loopback', 'http://127.0.0.1/'],
    ['cloud metadata', 'http://169.254.169.254/latest/meta-data'],
    ['.local host', 'https://printer.local/'],
    ['IPv6 loopback', 'https://[::1]/'],
    ['ftp', 'ftp://example.com/file'],
    ['javascript', 'javascript:alert(1)'],
    ['email', 'mailto:maya@example.com'],
  ])('refuses %s without going online', async (_, input) => {
    const deps = world();
    expect(await importRecipe(input, deps)).toMatchObject({ ok: false, error: 'invalid_link' });
    expect(deps.fetchPage).not.toHaveBeenCalled();
    expect(deps.getPostInfo).not.toHaveBeenCalled();
  });

  it.each([
    ['https://www.instagram.com/reel/C4x9/?igsh=1', 'https://instagram.com/p/C4x9'],
    ['https://www.tiktok.com/@maya/video/7341', 'https://m.tiktok.com/v/7341.html'],
    ['https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30'],
    ['https://www.budgetbytes.com/salmon/?utm_source=ig', 'budgetbytes.com/salmon'],
  ])('knows %s and %s are the same post', (a, b) => {
    expect(linkKey(a)).toBe(linkKey(b));
  });
});

describe('video posts: where the recipe is found', () => {
  it('caption with the recipe: no video, no pages', async () => {
    const deps = world({ post: { caption: `${MARK}: 2 salmon fillets, 1 cup rice…` } });
    const r = ok(await importRecipe(TIKTOK, deps));
    expect(r.via).toBe('caption');
    expect(r.draft.title).toBe('from post_title+caption');
    expect(deps.readVideo).not.toHaveBeenCalled();
    expect(deps.fetchPage).not.toHaveBeenCalled();
  });

  it('post title carries it (YouTube puts the dish there)', async () => {
    const deps = world({ post: { title: `Salmon bowl ${MARK}`, caption: 'Subscribe!' } });
    expect(ok(await importRecipe('https://www.youtube.com/watch?v=dQw4w9WgXcQ', deps)).via).toBe('caption');
  });

  it('caption links the blog post with structured data', async () => {
    const deps = world({
      post: { caption: 'Full recipe: https://cookwithmaya.com/salmon' },
      pages: { 'https://cookwithmaya.com/salmon': jsonLd('Gochujang Salmon') },
    });
    const r = ok(await importRecipe(TIKTOK, deps));
    expect(r.via).toBe('linked_page');
    expect(r.thumbnailUrl).toBe('https://cdn.example/post.jpg');
    expect(deps.readVideo).not.toHaveBeenCalled();
  });

  it('a linked page without a recipe on it: the video instead', async () => {
    const deps = world({
      post: { caption: 'Shop my pans: https://cookwithmaya.com/shop' },
      pages: { 'https://cookwithmaya.com/shop': '<html><title>Shop</title><p>Pans</p></html>' },
      video: { transcript: `${MARK} two fillets`, frames: [] },
    });
    expect(ok(await importRecipe(TIKTOK, deps)).via).toBe('video');
  });

  it('a linked page that is down: the video instead', async () => {
    const deps = world({
      post: { caption: 'Recipe https://cookwithmaya.com/salmon' },
      pages: { 'https://cookwithmaya.com/salmon': new FetchError('HTTP 500', 'unreachable') },
      video: { transcript: `${MARK} two fillets`, frames: [] },
    });
    expect(ok(await importRecipe(TIKTOK, deps)).via).toBe('video');
  });

  it('links to other social profiles are not recipe pages', async () => {
    const deps = world({
      post: { caption: 'Follow https://instagram.com/cookwithmaya and https://youtube.com/@maya' },
      video: { transcript: `${MARK}`, frames: [] },
    });
    expect(ok(await importRecipe(TIKTOK, deps)).via).toBe('video');
    expect(deps.fetchPage).not.toHaveBeenCalledWith(new URL('https://instagram.com/cookwithmaya'));
  });

  it('"recipe on my website": the bio link, before the video', async () => {
    const profile = `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({
      __DEFAULT_SCOPE__: {
        'webapp.user-detail': { userInfo: { user: { signature: '', bioLink: { link: 'https://cookwithmaya.com' } } } },
      },
    })}</script>`;
    const deps = world({
      post: { caption: 'Gochujang Salmon 🔥 full recipe on my website!' },
      pages: {
        'https://www.tiktok.com/@cookwithmaya': profile,
        'https://cookwithmaya.com/wp-json/wp/v2/search?search=gochujang%20salmon&per_page=10': JSON.stringify([
          { title: 'Gochujang Salmon', url: 'https://cookwithmaya.com/gochujang-salmon/' },
        ]),
        'https://cookwithmaya.com/gochujang-salmon/': jsonLd('Gochujang Salmon'),
      },
    });
    const r = ok(await importRecipe(TIKTOK, deps));
    expect(r.via).toBe('linked_page');
    expect(deps.readVideo).not.toHaveBeenCalled();
  });

  it('the video: speech and on-screen text', async () => {
    const deps = world({ video: { transcript: 'two salmon fillets', frames: [`frame with ${MARK}`] } });
    const r = ok(await importRecipe('https://www.instagram.com/reel/C4x9/', deps));
    expect(r.via).toBe('video');
    expect(r.draft.title).toContain('speech_transcript');
    expect(r.draft.title).toContain('frames');
  });

  it('nothing anywhere: no_recipe, after trying everything once', async () => {
    const deps = world({ post: { caption: 'Day 3 of my bulk 💪' } });
    expect(await importRecipe(TIKTOK, deps)).toMatchObject({ ok: false, error: 'no_recipe' });
    expect(deps.readVideo).toHaveBeenCalledTimes(1);
    expect(deps.extract).toHaveBeenCalledTimes(2);
  });

  it('keeps the full address of a short link, the creator, views and the post date', async () => {
    const deps = world({
      post: {
        caption: MARK,
        canonicalUrl: 'https://www.tiktok.com/@cookwithmaya/video/7341?_r=1',
        viewCount: 2_400_000,
        postedAt: '2026-10-12T12:00:00.000Z',
      },
    });
    const r = ok(await importRecipe('https://vm.tiktok.com/ZM6abc/', deps));
    expect(r.draft.source).toEqual({ platform: 'tiktok', url: TIKTOK, author: '@cookwithmaya' });
    expect(r.stats).toEqual({ viewCount: 2_400_000, postedAt: '2026-10-12T12:00:00.000Z' });
  });

  it('no handle and no thumbnail: still a recipe, the page picture as cover', async () => {
    const deps = world({
      post: { caption: 'https://cookwithmaya.com/salmon', author: null, thumbnailUrl: null },
      pages: {
        'https://cookwithmaya.com/salmon': jsonLd(
          'Salmon',
          '<meta property="og:image" content="https://cookwithmaya.com/s.jpg">',
        ),
      },
    });
    const r = ok(await importRecipe(TIKTOK, deps));
    expect(r.draft.source.author).toBeNull();
    expect(r.thumbnailUrl).toBe('https://cookwithmaya.com/s.jpg');
  });
});

describe('video posts: what goes wrong', () => {
  it.each(['private', 'not_found', 'unsupported', 'too_long', 'failed'] as const)(
    'the post can’t be opened: %s',
    async (kind) => {
      const deps = world({ post: new MediaError(`yt-dlp: ${kind}`, kind) });
      expect(await importRecipe(TIKTOK, deps)).toMatchObject({ ok: false, error: kind });
      expect(deps.extract).not.toHaveBeenCalled();
    },
  );

  // What yt-dlp actually prints, as seen in the live suite and in the server log.
  it.each([
    [
      "ERROR: [Instagram] C4x9: This content may be inappropriate: It's unavailable for certain audiences. Use --cookies, login required",
      'private',
    ],
    ["ERROR: [youtube] abc: Private video. Sign in if you've been granted access to this video", 'private'],
    ['ERROR: [youtube] abc: Join this channel to get access to members-only content', 'private'],
    ['ERROR: [TikTok] 1: Your IP address is blocked from accessing this post', 'not_found'],
    [
      'ERROR: [Instagram] ZZZ: Instagram sent an empty media response. Check if this post is accessible in your browser',
      'not_found',
    ],
    ['ERROR: [youtube] abc: Video unavailable. This video has been removed by the uploader', 'not_found'],
    ['ERROR: [generic] Unable to download webpage: HTTP Error 404: Not Found', 'not_found'],
    ['ERROR: Unsupported URL: https://example.com/clip', 'unsupported'],
    ['File is larger than max-filesize (52428800 bytes > 50000000 bytes). Aborting.', 'too_long'],
    ['ERROR: [TikTok] 1: Unable to extract webpage video data', 'failed'],
  ] as const)('yt-dlp says “%s”', (stderr, kind) => {
    expect(mediaErrorKind(stderr)).toBe(kind);
  });

  it('the video is too long to read once the caption came up empty', async () => {
    const deps = world({ video: new MediaError('Video is 45 min long', 'too_long') });
    expect(await importRecipe('https://www.youtube.com/watch?v=dQw4w9WgXcQ', deps)).toMatchObject({
      ok: false,
      error: 'too_long',
    });
  });

  it('the model is down', async () => {
    const deps = world({ post: { caption: MARK }, model: async () => Promise.reject(new Error('overloaded')) });
    expect(await importRecipe(TIKTOK, deps)).toMatchObject({ ok: false, error: 'failed' });
  });

  it('something unexpected while opening the post', async () => {
    const deps = world({ post: new TypeError('Cannot read properties of undefined') });
    expect(await importRecipe(TIKTOK, deps)).toMatchObject({ ok: false, error: 'failed' });
  });
});

describe('websites', () => {
  const URL_ = 'https://www.budgetbytes.com/salmon';

  it('a recipe page with structured data, credited to the site name', async () => {
    const deps = world({
      pages: { [URL_]: jsonLd('Salmon', '<meta property="og:site_name" content="Budget Bytes">') },
    });
    const r = ok(await importRecipe(URL_, deps));
    expect(r.via).toBe('page');
    expect(r.draft.title).toBe('from page_title+recipe_structured_data');
    expect(r.draft.source).toEqual({ platform: 'website', url: URL_, author: 'Budget Bytes' });
    expect(deps.getPostInfo).not.toHaveBeenCalled();
  });

  it('no site name: the page author, else the domain', async () => {
    const byAuthor = world({ pages: { [URL_]: jsonLd('Salmon', '<meta name="author" content="Beth M">') } });
    expect(ok(await importRecipe(URL_, byAuthor)).draft.source.author).toBe('Beth M');
    const bare = world({ pages: { [URL_]: jsonLd('Salmon') } });
    expect(ok(await importRecipe(URL_, bare)).draft.source.author).toBe('budgetbytes.com');
  });

  it('no structured data: the recipe is read from the visible text', async () => {
    const deps = world({
      pages: {
        [URL_]: `<html><title>Salmon</title><nav>Menu</nav><p>${MARK}: 2 fillets</p><script>x()</script></html>`,
      },
    });
    const r = ok(await importRecipe(URL_, deps));
    expect(r.draft.title).toBe('from page_title+page_text');
  });

  it('broken structured data: the visible text', async () => {
    const deps = world({
      pages: {
        [URL_]: `<script type="application/ld+json">{"@type":"Recipe",</script><p>${MARK}: 2 fillets</p>`,
      },
    });
    expect(ok(await importRecipe(URL_, deps)).draft.title).toBe('from page_title+page_text');
  });

  it('Pinterest pins are read as pages', async () => {
    const deps = world({ pages: { 'https://www.pinterest.com/pin/123/': jsonLd('Pinned salmon') } });
    expect(ok(await importRecipe('https://www.pinterest.com/pin/123/', deps)).draft.source.platform).toBe('pinterest');
    expect(deps.getPostInfo).not.toHaveBeenCalled();
  });

  it.each([
    ['a page with no recipe', '<html><title>About us</title><p>We love food.</p></html>', 'no_recipe'],
    ['a missing page', new FetchError('Page not found (404)', 'not_found'), 'not_found'],
    ['a site that blocks us', new FetchError('Site refused (403)', 'blocked'), 'unsupported'],
    ['a site that is down', new FetchError('HTTP 502', 'unreachable'), 'unsupported'],
  ] as const)('%s', async (_, page, error) => {
    const deps = world({ pages: { [URL_]: page } });
    expect(await importRecipe(URL_, deps)).toMatchObject({ ok: false, error });
  });
});

describe('what the model gives back is cleaned', () => {
  const base = recipe('x');
  it.each([
    ['blank title', { title: '   ' }, (d) => expect(d.title).toBe('Untitled recipe')],
    ['no servings', { servings: null }, (d) => expect(d.servings).toBe(2)],
    ['absurd servings', { servings: 400 }, (d) => expect(d.servings).toBe(50)],
    ['negative time', { totalMinutes: -10 }, (d) => expect(d.totalMinutes).toBeNull()],
    ['fractional time', { totalMinutes: 24.6 }, (d) => expect(d.totalMinutes).toBe(25)],
    [
      'blank and zero ingredients',
      {
        ingredients: [
          { name: ' ', quantity: 1, unit: '', estimated: false },
          { name: ' Salt ', quantity: 0, unit: ' to taste ', estimated: false },
        ],
      },
      (d) => expect(d.ingredients).toEqual([{ name: 'Salt', quantity: null, unit: 'to taste' }]),
    ],
    [
      'blank steps and nonsense timers',
      {
        steps: [
          { text: '', timerSeconds: 60, timerLabel: 'x' },
          { text: 'Rest.', timerSeconds: -5, timerLabel: 'bogus' },
          { text: 'Bake.', timerSeconds: 1200.4, timerLabel: '  ' },
        ],
      },
      (d) =>
        expect(d.steps).toEqual([
          { text: 'Rest.', timerSeconds: null, timerLabel: null },
          { text: 'Bake.', timerSeconds: 1200, timerLabel: null },
        ]),
    ],
    [
      'amounts the source never gave are kept as estimates',
      {
        ingredients: [
          { name: 'Chicken thighs', quantity: 600, unit: 'g', estimated: true },
          { name: 'Garlic', quantity: 4, unit: 'cloves', estimated: false },
          { name: 'Salt', quantity: null, unit: 'to taste', estimated: true },
        ],
      },
      (d) =>
        expect(d.ingredients).toEqual([
          { name: 'Chicken thighs', quantity: 600, unit: 'g', estimated: true },
          { name: 'Garlic', quantity: 4, unit: 'cloves' },
          { name: 'Salt', quantity: null, unit: 'to taste' },
        ]),
    ],
    [
      'impossible nutrition',
      { nutritionPerServing: { kcal: Number.NaN, protein: -3, carbs: 52.6, fat: 19, fiber: null, sodium: 820 } },
      (d) => expect(d.nutrition).toEqual({ kcal: 0, protein: 0, carbs: 53, fat: 19, fiber: null, sodium: 820 }),
    ],
  ] as [string, Partial<Extraction>, (d: ReturnType<typeof toDraftParts>) => void][])('%s', (_, change, check) => {
    check(toDraftParts({ ...base, ...change }));
  });
});

describe('POST /import', () => {
  const send = (app: ReturnType<typeof createApp>, body: string, device = 'device-matrix0000000001') =>
    app.request('/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-ds-device': device },
      body,
    });

  it.each([
    ['not JSON', 'nope'],
    ['no url', '{}'],
    ['url not a string', '{"url":42}'],
    ['empty url', '{"url":""}'],
    ['url too long', JSON.stringify({ url: `https://x.com/${'a'.repeat(2100)}` })],
  ])('rejects %s', async (_, body) => {
    const res = await send(createApp({ importDeps: world() }), body);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: 'invalid_link' });
  });

  it('hides what broke inside, but says which kind of failure', async () => {
    const deps = world({ post: new TypeError('secret stack detail') });
    const res = await send(createApp({ importDeps: deps }), JSON.stringify({ url: TIKTOK }));
    expect(await res.json()).toEqual({ ok: false, error: 'failed', message: 'Something went wrong' });
    const priv = world({ post: new MediaError('login required', 'private') });
    const res2 = await send(createApp({ importDeps: priv }), JSON.stringify({ url: TIKTOK }));
    expect(await res2.json()).toMatchObject({ ok: false, error: 'private', message: 'login required' });
  });

  it('counts only imports that found a recipe, and serves a known post without reading it', async () => {
    const db = openDb(':memory:');
    const deps = world({ post: { caption: MARK } });
    const app = createApp({ db, importDeps: deps, fetchCover: async () => null });
    const used = async () =>
      (
        (await (await app.request('/plan', { headers: { 'x-ds-device': 'device-matrix0000000001' } })).json()) as {
          plan: { importsUsed: number };
        }
      ).plan.importsUsed;

    const nothing = createApp({ db, importDeps: world({ post: { caption: 'gym day' } }) });
    expect(
      await (await send(nothing, JSON.stringify({ url: 'https://www.tiktok.com/@x/video/1' }))).json(),
    ).toMatchObject({
      error: 'no_recipe',
    });
    expect(await used()).toBe(0);

    expect(await (await send(app, JSON.stringify({ url: TIKTOK }))).json()).toMatchObject({ via: 'caption' });
    expect(await (await send(app, JSON.stringify({ url: `${TIKTOK}?is_from_webapp=1` }))).json()).toMatchObject({
      via: 'known',
    });
    expect(deps.getPostInfo).toHaveBeenCalledTimes(1);
    expect(await used()).toBe(2);
  });
});

describe('POST /import/images (screenshots, cookbook photos)', () => {
  const img = (tag = '') => `${tag}${'A'.repeat(200)}`;
  const send = (app: ReturnType<typeof createApp>, body: unknown) =>
    app.request('/import/images', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-ds-device': 'device-matrix0000000002' },
      body: JSON.stringify(body),
    });

  it.each([
    ['screenshots of a post', 'screenshots', 'screenshot'],
    ['a cookbook page', 'cookbook', 'cookbook'],
  ] as const)('%s', async (_, kind, platform) => {
    const res = await send(createApp({ importDeps: world() }), { kind, images: [img(MARK), img()] });
    expect(await res.json()).toMatchObject({
      ok: true,
      via: 'images',
      thumbnailUrl: null,
      draft: { source: { platform, url: null } },
    });
  });

  it('images without a recipe in them', async () => {
    const res = await send(createApp({ importDeps: world() }), { kind: 'screenshots', images: [img('cat photo')] });
    expect(await res.json()).toMatchObject({ ok: false, error: 'no_recipe' });
  });

  it.each([
    ['no images', { kind: 'screenshots', images: [] }],
    ['seven images', { kind: 'screenshots', images: Array(7).fill(img()) }],
    ['a tiny non-image', { kind: 'screenshots', images: ['abc'] }],
    ['an unknown kind', { kind: 'receipt', images: [img()] }],
    ['no kind', { images: [img()] }],
  ])('rejects %s', async (_, body) => {
    const res = await send(createApp({ importDeps: world() }), body);
    expect(res.status).toBe(400);
  });

  it('the model is down', async () => {
    const deps = world({ model: async () => Promise.reject(new Error('overloaded')) });
    const res = await send(createApp({ importDeps: deps }), { kind: 'cookbook', images: [img(MARK)] });
    expect(await res.json()).toEqual({ ok: false, error: 'failed', message: 'Something went wrong' });
  });
});
