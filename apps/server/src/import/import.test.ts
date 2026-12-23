import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../app';
import type { Extraction } from './extract';
import { MediaError } from './media';
import { findSiteLink, importRecipe, type ImportDeps } from './pipeline';
import { detectPlatform, isPrivateHost, parseRecipeUrl } from '@dinnershelf/shared';
import { parsePage } from './website';

const RECIPE: Extraction = {
  status: 'recipe',
  creditedTo: null,
  title: 'Crispy Gochujang Salmon Bowl',
  servings: 2,
  totalMinutes: 25,
  ingredients: [
    { name: 'Salmon fillets', englishName: 'Salmon fillets', quantity: 2, unit: '× 150 g', estimated: false },
    { name: 'Salt', englishName: 'Salt', quantity: null, unit: 'to taste', estimated: false },
    { name: '  ', englishName: '  ', quantity: 1, unit: '', estimated: false },
  ],
  steps: [
    { text: 'Cook the rice.', timerSeconds: 900, timerLabel: 'Rice' },
    { text: 'Air-fry the salmon.', timerSeconds: -5, timerLabel: 'bogus' },
  ],
  nutritionPerServing: { kcal: 540.4, protein: 38, carbs: 52, fat: 19, fiber: null, sodium: 820 },
};
const NO_RECIPE: Extraction = { ...RECIPE, status: 'no_recipe', ingredients: [], steps: [] };

function deps(over: Partial<ImportDeps> = {}): ImportDeps {
  return {
    fetchPage: vi.fn(async () => '<html><title>Nothing</title></html>'),
    getPostInfo: vi.fn(async () => ({
      caption: 'So good 😍 #salmon',
      title: null,
      author: '@cookwithmaya',
      thumbnailUrl: 'https://cdn.example/thumb.jpg',
      durationSeconds: 58,
    })),
    readVideo: vi.fn(async () => ({ transcript: 'two salmon fillets, a cup of rice', frames: ['AAAA'] })),
    extract: vi.fn(async () => RECIPE),
    ...over,
  };
}

describe('parseRecipeUrl', () => {
  it('finds the link inside share text and strips tracking', () => {
    const u = parseRecipeUrl('Check this out! https://www.tiktok.com/@maya/video/123?is_from_webapp=1&_r=1 🔥');
    expect(u.href).toBe('https://www.tiktok.com/@maya/video/123');
  });
  it('accepts a bare domain', () => {
    expect(parseRecipeUrl('budgetbytes.com/salmon').href).toBe('https://budgetbytes.com/salmon');
  });
  it('rejects text without a link and private hosts', () => {
    expect(() => parseRecipeUrl('salmon bowl')).toThrow();
    expect(() => parseRecipeUrl('http://localhost:8080/x')).toThrow();
    expect(() => parseRecipeUrl('http://192.168.1.1/')).toThrow();
  });
});

describe('detectPlatform', () => {
  it.each([
    ['https://vm.tiktok.com/ZM123/', 'tiktok'],
    ['https://www.instagram.com/reel/C4x9/', 'instagram'],
    ['https://youtu.be/abc', 'youtube'],
    ['https://pin.it/xyz', 'pinterest'],
    ['https://www.budgetbytes.com/x', 'website'],
  ])('%s → %s', (url, platform) => expect(detectPlatform(new URL(url))).toBe(platform));
});

describe('isPrivateHost', () => {
  it('flags internal addresses only', () => {
    expect(isPrivateHost('10.0.0.5')).toBe(true);
    expect(isPrivateHost('172.20.1.1')).toBe(true);
    expect(isPrivateHost('::1')).toBe(true);
    expect(isPrivateHost('8.8.8.8')).toBe(false);
    expect(isPrivateHost('example.com')).toBe(false);
  });
});

describe('parsePage', () => {
  it('pulls schema.org Recipe out of a @graph', () => {
    const html = `<html><head><meta property="og:title" content="Salmon &amp; Rice">
      <meta property="og:site_name" content="Budget Bytes">
      <script type="application/ld+json">{"@graph":[{"@type":"WebPage"},{"@type":"Recipe","name":"Salmon","recipeIngredient":["1 cup rice"]}]}</script>
      </head><body><p>Hello</p></body></html>`;
    const page = parsePage(html);
    expect(page.title).toBe('Salmon & Rice');
    expect(page.siteName).toBe('Budget Bytes');
    expect(JSON.parse(page.recipeJsonLd!)).toMatchObject({ name: 'Salmon', recipeIngredient: ['1 cup rice'] });
  });
  it('falls back to visible text without scripts', () => {
    const page = parsePage('<body><script>var x=1</script><h1>Soup</h1><p>2 carrots</p></body>');
    expect(page.recipeJsonLd).toBeNull();
    expect(page.text).toContain('Soup');
    expect(page.text).not.toContain('var x');
  });
});

describe('findSiteLink', () => {
  it('skips social profiles and returns the first website', () => {
    const caption = 'Full recipe 👉 https://linktr.ee/maya and https://www.cookwithmaya.com/salmon-bowl/ ✨';
    expect(findSiteLink(caption)?.href).toBe('https://www.cookwithmaya.com/salmon-bowl/');
  });
});

describe('importRecipe', () => {
  it('uses the caption when it has the recipe, without touching the video', async () => {
    const d = deps();
    const r = await importRecipe('https://www.tiktok.com/@cookwithmaya/video/7341', d);
    expect(r.ok && r.via).toBe('caption');
    expect(d.readVideo).not.toHaveBeenCalled();
    if (!r.ok) throw new Error();
    expect(r.draft.source).toEqual({
      platform: 'tiktok',
      url: 'https://www.tiktok.com/@cookwithmaya/video/7341',
      author: '@cookwithmaya',
    });
    // Cleaned: blank ingredient dropped, bad timer removed, numbers rounded.
    expect(r.draft.ingredients).toHaveLength(2);
    expect(r.draft.steps[1]).toEqual({ text: 'Air-fry the salmon.', timerSeconds: null, timerLabel: null });
    expect(r.draft.nutrition?.kcal).toBe(540);
  });

  it('saves the full post address when a short link was shared', async () => {
    const d = deps({
      getPostInfo: async () => ({
        caption: 'Recipe below',
        title: null,
        author: '@maya',
        thumbnailUrl: null,
        durationSeconds: 30,
        canonicalUrl: 'https://www.tiktok.com/@maya/video/7341',
      }),
    });
    const r = await importRecipe('https://vm.tiktok.com/ZM6abc/', d);
    expect(r.ok && r.draft.source.url).toBe('https://www.tiktok.com/@maya/video/7341');
  });

  it('falls back to the video when the caption has no recipe', async () => {
    const extract = vi.fn<ImportDeps['extract']>().mockResolvedValueOnce(NO_RECIPE).mockResolvedValueOnce(RECIPE);
    const d = deps({ extract });
    const r = await importRecipe('https://www.instagram.com/reel/C4x9/', d);
    expect(r.ok && r.via).toBe('video');
    const videoCall = extract.mock.calls[1][0];
    expect(videoCall.frames).toEqual(['AAAA']);
    expect(videoCall.texts.find((t) => t.label === 'speech_transcript')?.body).toContain('salmon');
  });

  it('tries the creator’s site from the caption before the video', async () => {
    const extract = vi.fn<ImportDeps['extract']>().mockResolvedValueOnce(NO_RECIPE).mockResolvedValueOnce(RECIPE);
    const d = deps({
      extract,
      getPostInfo: async () => ({
        caption: 'Recipe: https://cookwithmaya.com/salmon',
        title: null,
        author: '@cookwithmaya',
        thumbnailUrl: null,
        durationSeconds: 40,
      }),
      fetchPage: async () => '<script type="application/ld+json">{"@type":"Recipe","name":"Salmon"}</script>',
    });
    const r = await importRecipe('https://www.tiktok.com/@cookwithmaya/video/1', d);
    expect(r.ok && r.via).toBe('linked_page');
    expect(d.readVideo).not.toHaveBeenCalled();
  });

  it('reports no_recipe when neither caption nor video has one', async () => {
    const r = await importRecipe('https://www.tiktok.com/@x/video/1', deps({ extract: async () => NO_RECIPE }));
    expect(r).toMatchObject({ ok: false, error: 'no_recipe' });
  });

  it('maps private posts and bad links to their own errors', async () => {
    const priv = deps({
      getPostInfo: async () => {
        throw new MediaError('login required', 'private');
      },
    });
    expect(await importRecipe('https://www.instagram.com/p/abc/', priv)).toMatchObject({ ok: false, error: 'private' });
    expect(await importRecipe('just some words', deps())).toMatchObject({ ok: false, error: 'invalid_link' });
  });

  it('reads websites through the page, not yt-dlp', async () => {
    const d = deps();
    const r = await importRecipe('https://www.budgetbytes.com/salmon', d);
    expect(r.ok && r.via).toBe('page');
    expect(d.getPostInfo).not.toHaveBeenCalled();
    if (r.ok) expect(r.draft.source.author).toBe('budgetbytes.com');
  });
});

describe('POST /import', () => {
  it('returns the draft', async () => {
    const app = createApp({ importDeps: deps() });
    const res = await app.request('/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://www.tiktok.com/@cookwithmaya/video/7341' }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      ok: true,
      via: 'caption',
      draft: { title: 'Crispy Gochujang Salmon Bowl' },
    });
  });
  it('rejects a malformed body', async () => {
    const res = await createApp({ importDeps: deps() }).request('/import', { method: 'POST', body: 'nope' });
    expect(res.status).toBe(400);
  });
});

describe('POST /import/images', () => {
  const body = (kind: string, images: string[]) => ({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind, images }),
  });
  const img = 'A'.repeat(200);

  it('reads screenshots and credits the creator seen in them', async () => {
    const extract = vi.fn<ImportDeps['extract']>().mockResolvedValue({ ...RECIPE, creditedTo: '@honeyandgarlic' });
    const res = await createApp({ importDeps: deps({ extract }) }).request(
      '/import/images',
      body('screenshots', [img, img]),
    );
    const json = await res.json();
    expect(json).toMatchObject({
      ok: true,
      via: 'images',
      draft: { source: { platform: 'screenshot', url: null, author: '@honeyandgarlic' } },
    });
    expect(extract.mock.calls[0][0]).toMatchObject({ imagesAre: 'screenshots', frames: [img, img] });
  });

  it('marks cookbook photos and rejects too many images', async () => {
    const app = createApp({ importDeps: deps() });
    const ok = await (await app.request('/import/images', body('cookbook', [img]))).json();
    expect(ok.draft.source.platform).toBe('cookbook');
    const tooMany = await app.request('/import/images', body('screenshots', Array(7).fill(img)));
    expect(tooMany.status).toBe(400);
  });
});

describe('POST /nutrition', () => {
  it('returns the estimate', async () => {
    const nutrition = { kcal: 400, protein: 20, carbs: 40, fat: 15, fiber: 5, sodium: 600 };
    const app = createApp({ estimateNutrition: async () => nutrition });
    const res = await app.request('/nutrition', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Soup', servings: 2, ingredients: [{ name: 'Carrot', quantity: 2, unit: '', estimated: false }] }),
    });
    expect(await res.json()).toEqual({ ok: true, nutrition });
  });
});

describe('free import limit', () => {
  const importAs = async (
    app: ReturnType<typeof createApp>,
    device: string,
    url = 'https://www.tiktok.com/@maya/video/1',
  ) => {
    const res = await app.request('/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-DS-Device': device },
      body: JSON.stringify({ url }),
    });
    return (await res.json()) as { ok: boolean; error?: string; resetsAt?: string };
  };

  it('allows 10 recipes a month per device, then says when they come back', async () => {
    const app = createApp({ importDeps: deps() });
    const device = 'device-aaaaaaaaaaaaaaaa';
    for (let i = 0; i < 10; i++) expect((await importAs(app, device)).ok).toBe(true);
    const blocked = await importAs(app, device);
    expect(blocked).toMatchObject({ ok: false, error: 'limit' });
    expect(blocked.resetsAt).toMatch(/^\d{4}-\d{2}-01T00:00:00/);
    // Another phone has its own allowance.
    expect((await importAs(app, 'device-bbbbbbbbbbbbbbbb')).ok).toBe(true);
    const plan = (await (await app.request('/plan', { headers: { 'X-DS-Device': device } })).json()) as {
      plan: { importsUsed: number; importLimit: number; premium: boolean };
    };
    expect(plan.plan).toMatchObject({ importsUsed: 10, importLimit: 10, premium: false });
  });

  it('does not count imports that found no recipe', async () => {
    const app = createApp({
      importDeps: deps({
        extract: vi.fn(async () => NO_RECIPE),
        readVideo: vi.fn(async () => ({ transcript: '', frames: [] })),
      }),
    });
    for (let i = 0; i < 12; i++) expect((await importAs(app, 'device-cccccccccccccccc')).error).toBe('no_recipe');
  });
});

describe('swap', () => {
  it('keeps only sensible changes from the model', async () => {
    const { applySwap } = await import('./swap');
    const input = {
      title: 'Bowl',
      ingredients: [
        { name: 'Soy sauce', quantity: 1, unit: 'tbsp', estimated: false },
        { name: 'Toasted sesame oil', quantity: 1, unit: 'tsp', estimated: false },
      ],
      steps: [
        { text: 'Whisk soy sauce and sesame oil.', timerSeconds: null, timerLabel: null },
        { text: 'Simmer.', timerSeconds: 300, timerLabel: 'Sauce' },
      ],
      replace: [1],
      reason: 'sesame allergy',
    };
    const out = applySwap(input, {
      swaps: [
        { index: 1, name: 'Neutral oil', englishName: 'Neutral oil', quantity: 1, unit: 'tsp' },
        { index: 0, name: 'Coconut aminos', englishName: 'Coconut aminos', quantity: 1, unit: 'tbsp' },
      ],
      steps: ['1. Whisk soy sauce and neutral oil.', 'Simmer.'],
      summary: 'Sesame oil swapped for neutral oil',
    });
    expect(out.ingredients.map((i) => i.name)).toEqual(['Soy sauce', 'Neutral oil']);
    expect(out.steps[0].text).toBe('Whisk soy sauce and neutral oil.');
    expect(out.steps[1]).toEqual(input.steps[1]);

    const short = applySwap(input, { swaps: [], steps: ['only one'], summary: '' });
    expect(short.steps).toEqual(input.steps);
  });
});
