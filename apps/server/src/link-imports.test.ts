import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { ImportJob } from '@dinnershelf/shared';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from './app';
import { openDb } from './db';
import type { Extraction } from './import/extract';
import type { ImportDeps } from './import/pipeline';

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
  // Reading waits until the test lets it go, like a slow video.
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const extract = vi.fn(async () => {
    await gate;
    return RECIPE;
  });
  const importDeps: ImportDeps = {
    fetchPage: async () => '<html></html>',
    getPostInfo: async (url) => ({
      caption: 'Salmon fillets, air fry 12 min',
      title: null,
      author: '@cookwithmaya',
      thumbnailUrl: null,
      durationSeconds: 40,
      canonicalUrl: url.href,
    }),
    readVideo: async () => ({ transcript: '', frames: [] }),
    extract,
  };
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dinnershelf-jobs-'));
  const app = createApp({ db, importDeps, dataDir, fetchCover: async () => null });
  const headers = { 'content-type': 'application/json', 'x-ds-device': 'device-aaaaaaaaaaaaaaaa' };
  const start = async (url: string) =>
    ((await (await app.request('/import/jobs', { method: 'POST', headers, body: JSON.stringify({ url }) })).json()) as {
      job: ImportJob;
    }).job;
  const get = async (id: string) =>
    ((await (await app.request(`/import/jobs/${id}`, { headers })).json()) as { job: ImportJob }).job;
  const until = async (id: string) => {
    for (;;) {
      const job = await get(id);
      if (job.status === 'done') return job;
      await new Promise((r) => setTimeout(r, 5));
    }
  };
  return { db, extract, release, start, get, until };
}

describe('links read on the server', () => {
  it('answers at once and has the recipe later, whatever the phone does', async () => {
    const { release, start, get, until } = setup();
    const job = await start('https://www.tiktok.com/@cookwithmaya/video/7341');
    expect(job.status).toBe('queued');
    expect((await get(job.id)).status).not.toBe('done');
    release();
    const done = await until(job.id);
    expect(done.result).toMatchObject({ ok: true, draft: { title: 'Crispy Gochujang Salmon Bowl' } });
  });

  it('hands back a link someone already brought without queueing it', async () => {
    const { extract, release, start, until } = setup();
    release();
    await until((await start('https://www.tiktok.com/@cookwithmaya/video/7341')).id);
    const again = await start('https://www.tiktok.com/@cookwithmaya/video/7341?is_from_webapp=1');
    expect(again).toMatchObject({ status: 'done', result: { ok: true, via: 'known' } });
    expect(extract).toHaveBeenCalledTimes(1);
  });

  it('counts links still being read toward the free limit', async () => {
    const { start } = setup();
    const jobs: ImportJob[] = [];
    for (let i = 0; i < 11; i++) jobs.push(await start(`https://www.tiktok.com/@cookwithmaya/video/${7000 + i}`));
    expect(jobs.slice(0, 10).every((j) => j.status === 'queued')).toBe(true);
    expect(jobs[10]).toMatchObject({ status: 'done', result: { ok: false, error: 'limit' } });
  });

  it('says so for an import it doesn’t know', async () => {
    const { get } = setup();
    expect(await get('nope')).toBeUndefined();
  });
});
