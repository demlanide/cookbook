import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { createApp } from './app';
import { openDb } from './db';
import type { Extraction } from './import/extract';
import type { ImportDeps } from './import/pipeline';
import { linkKey } from './import-cache';

const RECIPE: Extraction = {
  status: 'recipe',
  creditedTo: null,
  title: 'Crispy Gochujang Salmon Bowl',
  servings: 2,
  totalMinutes: 25,
  ingredients: [{ name: 'Salmon fillets', englishName: 'Salmon fillets', quantity: 2, unit: '', estimated: false }],
  steps: [{ text: 'Air-fry the salmon.', timerSeconds: null, timerLabel: null }],
  nutritionPerServing: { kcal: 540, protein: 38, carbs: 52, fat: 19, fiber: null, sodium: null },
};

function setup() {
  const db = openDb(':memory:');
  const extract = vi.fn(async () => RECIPE);
  const importDeps: ImportDeps = {
    fetchPage: async () => '<html></html>',
    getPostInfo: async () => ({
      caption: 'Salmon fillets, air fry 12 min',
      title: null,
      author: '@cookwithmaya',
      thumbnailUrl: 'https://cdn.example/thumb.jpg?sig=1',
      durationSeconds: 40,
      canonicalUrl: 'https://www.tiktok.com/@cookwithmaya/video/7341',
    }),
    readVideo: async () => ({ transcript: '', frames: [] }),
    extract,
  };
  const fetchCover = vi.fn(async () => ({ mime: 'image/jpeg', data: Buffer.from('jpeg') }));
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dinnershelf-covers-'));
  const app = createApp({ db, importDeps, fetchCover, dataDir });
  const importLink = async (url: string, device = 'device-aaaaaaaaaaaaaaaa') => {
    const res = await app.request('/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-ds-device': device },
      body: JSON.stringify({ url }),
    });
    return (await res.json()) as { ok: boolean; via?: string; thumbnailUrl?: string | null; draft?: { title: string } };
  };
  const used = async (device = 'device-aaaaaaaaaaaaaaaa') =>
    (
      (await (await app.request('/plan', { headers: { 'x-ds-device': device } })).json()) as {
        plan: { importsUsed: number };
      }
    ).plan.importsUsed;
  return { db, app, extract, fetchCover, importLink, used };
}

describe('link keys', () => {
  it('give one key per post however it was shared', () => {
    expect(linkKey('https://www.instagram.com/reel/C9xYz/?igsh=abc')).toBe('instagram:C9xYz');
    expect(linkKey('instagram.com/p/C9xYz')).toBe('instagram:C9xYz');
    expect(linkKey('https://www.tiktok.com/@maya/video/7341?is_from_webapp=1')).toBe('tiktok:7341');
    expect(linkKey('https://m.tiktok.com/v/7341.html')).toBe('tiktok:7341');
    expect(linkKey('https://youtu.be/dQw4w9WgXcQ?si=x')).toBe('youtube:dQw4w9WgXcQ');
    expect(linkKey('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('youtube:dQw4w9WgXcQ');
    expect(linkKey('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30')).toBe('youtube:dQw4w9WgXcQ');
    expect(linkKey('https://www.budgetbytes.com/salmon/?utm_source=x')).toBe('budgetbytes.com/salmon');
    expect(linkKey('not a link')).toBeNull();
  });
});

describe('importing a post someone brought before', () => {
  it('serves the kept recipe without reading it again, and still counts it', async () => {
    const { extract, importLink, used } = setup();
    expect(await importLink('https://vm.tiktok.com/ZMabc/')).toMatchObject({ ok: true, via: 'caption' });
    expect(extract).toHaveBeenCalledTimes(1);

    // The same short link, and the full one (remembered from the post's canonical address).
    for (const url of ['https://vm.tiktok.com/ZMabc', 'https://www.tiktok.com/@cookwithmaya/video/7341?_r=1']) {
      const again = await importLink(url, 'device-bbbbbbbbbbbbbbbb');
      expect(again).toMatchObject({ ok: true, via: 'known', draft: { title: 'Crispy Gochujang Salmon Bowl' } });
    }
    expect(extract).toHaveBeenCalledTimes(1);
    expect(await used('device-bbbbbbbbbbbbbbbb')).toBe(2);
  });

  it('keeps a copy of the cover and hands out our link from then on', async () => {
    const { app, db, fetchCover, importLink } = setup();
    await importLink('https://www.tiktok.com/@cookwithmaya/video/7341');
    await vi.waitFor(() => expect(fetchCover).toHaveBeenCalledTimes(1));
    await vi.waitFor(() =>
      expect(db.prepare('SELECT cover_mime FROM discover_recipes').get()).toEqual({ cover_mime: 'image/jpeg' }),
    );

    const again = await importLink('https://www.tiktok.com/@cookwithmaya/video/7341');
    expect(again.thumbnailUrl).toMatch(/^http:\/\/localhost\/discover\/recipes\/[\w-]+\/cover$/);
    const cover = await app.request(new URL(again.thumbnailUrl!).pathname);
    expect(cover.status).toBe(200);
    expect(cover.headers.get('content-type')).toBe('image/jpeg');

    await app.request('/discover/publish', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://www.tiktok.com/@cookwithmaya/video/7341' }),
    });
    const list = (await (await app.request('/discover/list')).json()) as { items: { imageUrl: string }[] };
    expect(list.items[0].imageUrl).toBe(again.thumbnailUrl);
  });

  it('reads a kept recipe afresh when it has ingredients without amounts, and keeps the new one', async () => {
    const { db, extract, importLink } = setup();
    await importLink('https://www.tiktok.com/@cookwithmaya/video/7341');
    db.prepare(`UPDATE discover_recipes SET ingredients = ?`).run(
      JSON.stringify([{ name: 'Chicken thighs', quantity: null, unit: '' }]),
    );
    expect(await importLink('https://www.tiktok.com/@cookwithmaya/video/7341')).toMatchObject({ via: 'caption' });
    expect(extract).toHaveBeenCalledTimes(2);
    const kept = db.prepare('SELECT ingredients FROM discover_recipes').get() as { ingredients: string };
    expect(JSON.parse(kept.ingredients)[0]).toMatchObject({ name: 'Salmon fillets', quantity: 2 });
    expect(await importLink('https://www.tiktok.com/@cookwithmaya/video/7341')).toMatchObject({ via: 'known' });
  });

  it('refuses a recipe the creator had taken down, without reading it again', async () => {
    const { db, extract, importLink } = setup();
    await importLink('https://www.tiktok.com/@cookwithmaya/video/7341');
    db.prepare(`UPDATE discover_recipes SET status = 'removed'`).run();
    expect(await importLink('https://www.tiktok.com/@cookwithmaya/video/7341')).toMatchObject({
      ok: false,
      error: 'removed',
    });
    expect(extract).toHaveBeenCalledTimes(1);
  });
});
