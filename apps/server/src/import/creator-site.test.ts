import { describe, expect, it, vi } from 'vitest';

import { bareDomains, findOnCreatorSite, matchScore, pointsToSite } from './creator-site';
import type { Extraction } from './extract';
import { importRecipe, type ImportDeps } from './pipeline';

/** A tiny fake internet: exact URL → body; anything else is a 404. */
function web(pages: Record<string, string>) {
  return vi.fn(async (url: URL) => {
    const body = pages[url.href];
    if (body === undefined) throw new Error(`404 ${url.href}`);
    return body;
  });
}

const recipeHtml = (name: string) =>
  `<html><title>${name}</title><script type="application/ld+json">{"@type":"Recipe","name":"${name}","recipeIngredient":["1 lb chicken"]}</script></html>`;

const tiktokProfile = (bio: string, signature = '') =>
  `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({
    __DEFAULT_SCOPE__: { 'webapp.user-detail': { userInfo: { user: { signature, bioLink: { link: bio } } } } },
  })}</script>`;

const wpSearch = (rows: { title: string; url: string }[]) => JSON.stringify(rows);

describe('pointsToSite', () => {
  it('spots captions that send you elsewhere for the recipe', () => {
    expect(pointsToSite('Full recipe is on my site linked in bio!')).toBe(true);
    expect(pointsToSite('Recipe in bio 🍗')).toBe(true);
    expect(pointsToSite('Printable recipe at the link')).toBe(true);
    expect(pointsToSite('Рецепт на сайте, ссылка в шапке профиля')).toBe(true);
    expect(pointsToSite('So good 😍 #salmon')).toBe(false);
    expect(pointsToSite('Recipe below 👇 1 cup rice')).toBe(false);
  });
});

describe('matching', () => {
  it('scores a slug or title against the dish', () => {
    expect(matchScore('Air Fryer Paprika Chicken', '/recipe/air-fryer-paprika-chicken/')).toBe(1);
    expect(matchScore('Air Fryer Paprika Chicken', 'Nashville Hot Chicken Tenders')).toBe(0.25);
    expect(matchScore('Easy Homemade Pancakes', 'Fluffy pancakes')).toBe(1);
  });
  it('reads domains written without https, but not email addresses', () => {
    expect(bareDomains('recipes at cookwithmaya.com ✉️ maya@gmail.com').map((u) => u.href)).toEqual([
      'https://cookwithmaya.com/',
    ]);
  });
});

describe('findOnCreatorSite', () => {
  const dish = 'Air Fryer Paprika Chicken';

  it('follows the TikTok bio link and finds the recipe with WordPress search', async () => {
    const fetchPage = web({
      'https://www.tiktok.com/@maya': tiktokProfile('https://maya-eats.com'),
      'https://maya-eats.com/wp-json/wp/v2/search?search=air%20fryer%20paprika%20chicken&per_page=10': wpSearch([
        { title: 'Spicy Chipotle Chicken', url: 'https://maya-eats.com/recipe/chipotle-chicken/' },
        { title: 'Air Fryer Paprika Chicken', url: 'https://maya-eats.com/recipe/air-fryer-paprika-chicken/' },
      ]),
      'https://maya-eats.com/recipe/air-fryer-paprika-chicken/': recipeHtml('Air Fryer Paprika Chicken'),
    });
    const hit = await findOnCreatorSite(
      { caption: 'Full recipe on my site linked in bio!', platform: 'tiktok', handle: '@maya', dish },
      { fetchPage },
    );
    expect(hit?.url.href).toBe('https://maya-eats.com/recipe/air-fryer-paprika-chicken/');
    expect(fetchPage).not.toHaveBeenCalledWith(new URL('https://maya-eats.com/recipe/chipotle-chicken/'));
  });

  it('opens a Linktree and uses the site behind it, falling back to the ?s= page', async () => {
    const fetchPage = web({
      'https://linktr.ee/maya': `<a href="https://www.amazon.com/shop/maya">Shop</a>
        <script>{"links":[{"url":"https:\\/\\/maya-eats.com\\/"}]}</script>`,
      'https://maya-eats.com/?s=air%20fryer%20paprika%20chicken': `<nav><a href="/about/">About</a></nav>
        <a href="https://maya-eats.com/air-fryer-paprika-chicken/">Air Fryer Paprika Chicken</a>`,
      'https://maya-eats.com/air-fryer-paprika-chicken/': recipeHtml('Paprika Chicken (Air Fryer)'),
    });
    const hit = await findOnCreatorSite(
      { caption: 'Recipe 👉 https://linktr.ee/maya', platform: 'instagram', handle: '@maya', dish },
      { fetchPage },
    );
    expect(hit?.url.href).toBe('https://maya-eats.com/air-fryer-paprika-chicken/');
  });

  it('guesses handle.com for Instagram only when the site links back to the same account', async () => {
    const pages = {
      'https://www.mayaeats.com/': '<a href="https://instagram.com/maya.eats">Instagram</a>',
      'https://www.mayaeats.com/sitemap.xml':
        '<urlset><url><loc>https://www.mayaeats.com/air-fryer-paprika-chicken/</loc></url></urlset>',
      'https://www.mayaeats.com/air-fryer-paprika-chicken/': recipeHtml(dish),
    };
    const input = { caption: 'Recipe in bio', platform: 'instagram' as const, dish };
    expect((await findOnCreatorSite({ ...input, handle: '@maya.eats' }, { fetchPage: web(pages) }))?.url.href).toBe(
      'https://www.mayaeats.com/air-fryer-paprika-chicken/',
    );
    const stranger = { ...pages, 'https://www.mayaeats.com/': '<a href="https://instagram.com/someoneelse">IG</a>' };
    expect(await findOnCreatorSite({ ...input, handle: '@maya.eats' }, { fetchPage: web(stranger) })).toBeNull();
  });

  it('refuses a recipe page for a different dish', async () => {
    const fetchPage = web({
      'https://www.tiktok.com/@maya': tiktokProfile('https://maya-eats.com'),
      'https://maya-eats.com/wp-json/wp/v2/search?search=air%20fryer%20paprika%20chicken&per_page=10': wpSearch([
        { title: 'Air Fryer Paprika Chicken', url: 'https://maya-eats.com/p/123' },
      ]),
      'https://maya-eats.com/p/123': recipeHtml('Lemon Drizzle Cake'),
    });
    const hit = await findOnCreatorSite(
      { caption: 'Recipe in bio', platform: 'tiktok', handle: '@maya', dish },
      { fetchPage },
    );
    expect(hit).toBeNull();
  });
});

describe('importRecipe with a creator site', () => {
  const NO_RECIPE: Extraction = {
    status: 'no_recipe',
    creditedTo: null,
    title: 'Air Fryer Paprika Chicken',
    servings: null,
    totalMinutes: null,
    ingredients: [],
    steps: [],
    nutritionPerServing: { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: null, sodium: null },
  };
  const RECIPE: Extraction = {
    ...NO_RECIPE,
    status: 'recipe',
    servings: 4,
    ingredients: [{ name: 'Chicken thighs', englishName: 'Chicken thighs', quantity: 1, unit: 'lb', estimated: false }],
    steps: [{ text: 'Air-fry.', timerSeconds: 1200, timerLabel: 'Air fryer' }],
  };

  it('reads the recipe from the site before downloading the video', async () => {
    const extract = vi.fn<ImportDeps['extract']>().mockResolvedValueOnce(NO_RECIPE).mockResolvedValueOnce(RECIPE);
    const d: ImportDeps = {
      fetchPage: web({
        'https://www.tiktok.com/@maya': tiktokProfile('https://maya-eats.com'),
        'https://maya-eats.com/wp-json/wp/v2/search?search=air%20fryer%20paprika%20chicken&per_page=10': wpSearch([
          { title: 'Air Fryer Paprika Chicken', url: 'https://maya-eats.com/recipe/air-fryer-paprika-chicken/' },
        ]),
        'https://maya-eats.com/recipe/air-fryer-paprika-chicken/': recipeHtml('Air Fryer Paprika Chicken'),
      }),
      getPostInfo: async () => ({
        caption: 'Air fryer paprika chicken 🫶🏼 Full recipe is on my site linked in bio!',
        title: null,
        author: '@maya',
        thumbnailUrl: 'https://cdn.example/t.jpg',
        durationSeconds: 40,
      }),
      readVideo: vi.fn(),
      extract,
    };
    const r = await importRecipe('https://www.tiktok.com/@maya/video/1', d);
    expect(r).toMatchObject({ ok: true, via: 'linked_page', thumbnailUrl: 'https://cdn.example/t.jpg' });
    expect(r.ok && r.draft.source).toEqual({
      platform: 'tiktok',
      url: 'https://www.tiktok.com/@maya/video/1',
      author: '@maya',
      recipeUrl: 'https://maya-eats.com/recipe/air-fryer-paprika-chicken/',
    });
    expect(d.readVideo).not.toHaveBeenCalled();
    expect(extract.mock.calls[1][0].texts.map((t) => t.label)).toContain('recipe_structured_data');
  });
});
