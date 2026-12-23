import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { createApp } from './app';
import { openDb } from './db';
import type { Extraction, ExtractInput } from './import/extract';
import type { ImportDeps } from './import/pipeline';

const SITE = 'https://maya-eats.com/recipe/paprika-chicken/';
const VIDEO = 'https://www.tiktok.com/@maya/video/7341';

const RECIPE: Extraction = {
  status: 'recipe',
  creditedTo: null,
  title: 'Paprika Chicken',
  servings: 2,
  totalMinutes: 30,
  ingredients: [{ name: 'Chicken thighs', englishName: 'Chicken thighs', quantity: 4, unit: '', estimated: false }],
  steps: [{ text: 'Roast the chicken.', timerSeconds: null, timerLabel: null }],
  nutritionPerServing: { kcal: 480, protein: 40, carbs: 5, fat: 30, fiber: null, sodium: null },
};
const NO_RECIPE: Extraction = { ...RECIPE, status: 'no_recipe', ingredients: [], steps: [] };

function setup() {
  const db = openDb(':memory:');
  // Only the site's page holds the recipe; the caption just links to it.
  const extract = vi.fn(async (input: ExtractInput) =>
    input.texts.some((t) => t.label === 'recipe_structured_data') ? RECIPE : NO_RECIPE,
  );
  const importDeps: ImportDeps = {
    fetchPage: async () =>
      `<html><head><title>Paprika Chicken</title><script type="application/ld+json">${JSON.stringify({
        '@type': 'Recipe',
        name: 'Paprika Chicken',
        recipeIngredient: ['4 chicken thighs'],
      })}</script></head><body></body></html>`,
    getPostInfo: async () => ({
      caption: `Paprika chicken, full recipe: ${SITE}`,
      title: null,
      author: '@maya',
      thumbnailUrl: 'https://cdn.example/t.jpg',
      durationSeconds: 40,
      canonicalUrl: VIDEO,
    }),
    readVideo: vi.fn(),
    extract,
  };
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dinnershelf-site-link-'));
  const app = createApp({ db, importDeps, dataDir, fetchCover: async () => null });
  const importLink = async (url: string) =>
    (await (
      await app.request('/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-ds-device': 'device-aaaaaaaaaaaaaaaa' },
        body: JSON.stringify({ url }),
      })
    ).json()) as { ok: boolean; via?: string; draft?: { title: string; source: { url: string; recipeUrl?: string } } };
  const kept = () => db.prepare('SELECT source_url, recipe_url FROM discover_recipes').all();
  return { extract, importLink, kept };
}

describe('a video whose caption links to the recipe on a site', () => {
  it('keeps the video as the source and the site as where the full recipe is; the site link finds it', async () => {
    const { extract, importLink, kept } = setup();
    const fromVideo = await importLink(VIDEO);
    expect(fromVideo).toMatchObject({ ok: true, via: 'linked_page', draft: { source: { url: VIDEO, recipeUrl: SITE } } });
    const calls = extract.mock.calls.length;

    const fromSite = await importLink(SITE);
    expect(fromSite).toMatchObject({ ok: true, via: 'known', draft: { source: { url: VIDEO, recipeUrl: SITE } } });
    expect(extract).toHaveBeenCalledTimes(calls);
    expect(kept()).toEqual([{ source_url: VIDEO, recipe_url: SITE }]);
  });

  it('when the site came first, the video takes that recipe over without the AI', async () => {
    const { extract, importLink, kept } = setup();
    expect(await importLink(SITE)).toMatchObject({ ok: true, via: 'page' });
    const calls = extract.mock.calls.length;

    const fromVideo = await importLink(VIDEO);
    expect(fromVideo).toMatchObject({ ok: true, draft: { title: 'Paprika Chicken', source: { url: VIDEO, recipeUrl: SITE } } });
    expect(extract).toHaveBeenCalledTimes(calls);
    expect(kept()).toEqual([{ source_url: VIDEO, recipe_url: SITE }]);
  });
});
