import { describe, expect, it, vi } from 'vitest';

import type { Extraction } from './extract';
import { MediaError } from './media';
import { importRecipe, type ImportDeps } from './pipeline';

const NO_RECIPE: Extraction = {
  status: 'no_recipe',
  creditedTo: null,
  title: '30 Days of Quick Healthy Recipes',
  servings: 2,
  totalMinutes: null,
  ingredients: [],
  steps: [],
  nutritionPerServing: { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: null, sodium: null },
};
const BOT = 'ERROR: [youtube] x: Sign in to confirm you’re not a bot. Use --cookies';

const deps = (over: Partial<ImportDeps>): ImportDeps => ({
  fetchPage: async () => '<html></html>',
  getPostInfo: async () => ({ caption: 'carolefood.com #shorts', title: null, author: '@carolefood', thumbnailUrl: null, durationSeconds: 13 }),
  readVideo: vi.fn(async () => {
    throw new MediaError(BOT, 'failed', true);
  }),
  extract: vi.fn(async () => NO_RECIPE),
  ...over,
});

describe('a video YouTube won’t let us download', () => {
  it('is "no recipe" once the caption had none, not a hiccup to retry', async () => {
    const r = await importRecipe('https://youtube.com/shorts/OIwC6Jv55Hk', deps({}));
    expect(r).toMatchObject({ ok: false, error: 'no_recipe' });
  });

  it('is a retryable failure when nothing could be read at all', async () => {
    const r = await importRecipe(
      'https://youtube.com/shorts/OIwC6Jv55Hk',
      deps({
        getPostInfo: async () => {
          throw new MediaError(BOT, 'failed', true);
        },
      }),
    );
    expect(r).toMatchObject({ ok: false, error: 'failed' });
  });
});
