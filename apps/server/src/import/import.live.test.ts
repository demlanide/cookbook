/**
 * Real links through the real import: yt-dlp, whisper, the sites and Claude. Slow, and it spends
 * API credit, so it runs only when asked:
 *
 *   cd apps/server && pnpm test:live
 *
 * Posts get deleted and sites change; a failure here means "look", not necessarily "broken".
 * The offline cases for every branch are in import-matrix.test.ts.
 */
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { ImportErrorCode, ImportVia } from '@dinnershelf/shared';

import { importRecipe } from './pipeline';

const live = !!process.env.DS_LIVE;
if (live) {
  try {
    process.loadEnvFile(path.join(import.meta.dirname, '../../.env'));
  } catch {
    // the key can come from the environment instead
  }
}

type Good = { url: string; via: ImportVia[]; author: string | RegExp; title: RegExp };
type Bad = { url: string; error: ImportErrorCode[] };

const RECIPES: [string, Good][] = [
  [
    'TikTok, recipe written in the caption or said in the video',
    {
      url: 'https://www.tiktok.com/@carolinagelen/video/7416901520387542304',
      via: ['caption', 'video'],
      author: '@carolinagelen',
      title: /chicken|couscous/i,
    },
  ],
  [
    'TikTok, "full recipe on my website" (bio link → the creator’s site)',
    {
      url: 'https://www.tiktok.com/@nutrientmatters/video/7499501829559012614',
      via: ['linked_page'],
      author: '@nutrientmatters',
      title: /paprika chicken/i,
    },
  ],
  [
    'Instagram reel',
    {
      url: 'https://www.instagram.com/reel/DMSzxDqtwuq/',
      via: ['caption', 'linked_page', 'video'],
      author: /^@/,
      title: /./,
    },
  ],
  [
    'YouTube video',
    {
      url: 'https://www.youtube.com/watch?v=LKRJJ7gBTgs',
      via: ['caption', 'linked_page', 'video'],
      author: /^@/,
      title: /./,
    },
  ],
  [
    'Food blog with structured data',
    {
      url: 'https://www.skinnytaste.com/gochujang-glazed-salmon/',
      via: ['page'],
      author: /skinnytaste/i,
      title: /gochujang.*salmon/i,
    },
  ],
];

const FAILURES: [string, Bad][] = [
  ['a page that is not a recipe', { url: 'https://en.wikipedia.org/wiki/Salmon', error: ['no_recipe'] }],
  [
    'a recipe page that does not exist',
    { url: 'https://www.skinnytaste.com/this-recipe-does-not-exist-48151623/', error: ['not_found'] },
  ],
  ['a TikTok video that does not exist', { url: 'https://www.tiktok.com/@tiktok/video/1', error: ['not_found'] }],
  [
    'an Instagram post that does not exist',
    { url: 'https://www.instagram.com/p/ZZZZZZZZZZZ/', error: ['not_found', 'private'] },
  ],
  ['a site that does not exist', { url: 'https://no-such-recipe-site-48151623.com/salmon', error: ['not_found'] }],
];

describe.skipIf(!live)('live imports', { timeout: 240_000 }, () => {
  it.each(RECIPES)('%s', async (_, want) => {
    const r = await importRecipe(want.url);
    if (!r.ok) throw new Error(`${r.error}: ${r.message}`);
    console.log(
      `  ${want.url}\n  → ${r.via}: “${r.draft.title}”, ${r.draft.ingredients.length} ingredients, ${r.draft.steps.length} steps`,
    );
    expect(want.via).toContain(r.via);
    expect(r.draft.title).toMatch(want.title);
    expect(r.draft.source.author ?? '').toMatch(want.author);
    expect(r.draft.ingredients.length).toBeGreaterThanOrEqual(3);
    expect(r.draft.steps.length).toBeGreaterThanOrEqual(2);
    expect(r.draft.ingredients.every((i) => i.name.trim().length > 0)).toBe(true);
    expect(r.draft.nutrition?.kcal ?? 0).toBeGreaterThan(0);
  });

  it.each(FAILURES)('%s', async (_, want) => {
    const r = await importRecipe(want.url);
    console.log(`  ${want.url}\n  → ${r.ok ? `recipe “${r.draft.title}”` : `${r.error}: ${r.message.slice(0, 120)}`}`);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(want.error).toContain(r.error);
  });
});
