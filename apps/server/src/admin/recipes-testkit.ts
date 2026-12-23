import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createApp } from '../app';
import { openDb } from '../db';
import type { Extraction, ExtractInput } from '../import/extract';
import type { PostInfo } from '../import/media';
import type { ImportDeps } from '../import/pipeline';
import { FetchError } from '../import/website';

import { createAdmin, type Role } from './auth';

/**
 * Test setup for the A3/A4 admin screens: an app over a fake internet and a fake model, and one
 * admin per role. The fake model finds a recipe when the caption contains RECIPE; its title is
 * the caption's first words before the marker.
 */

export const MARK = 'RECIPE';

/** What a post looks like to the fake platform: a caption, or a failure the first `failTimes` reads. */
export type FakePost = { caption: string; author?: string; failTimes?: number; delayMs?: number };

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

/** Each admin has their own password: it's what signs them in. */
export const passwordOf = (role: Role) => `a long ${role} password`;

export function adminKit() {
  const db = openDb(':memory:');
  const roles: Role[] = ['owner', 'editor', 'support', 'analyst'];
  for (const role of roles)
    createAdmin(db, { email: `${role}@dinnershelf.com`, name: role, role, password: passwordOf(role) });

  const posts = new Map<string, FakePost>();
  const reads = new Map<string, number>();
  let running = 0;
  let maxRunning = 0;
  const deps: ImportDeps = {
    fetchPage: async (url) => {
      throw new FetchError(`404 ${url.href}`, 'not_found');
    },
    getPostInfo: async (url): Promise<PostInfo> => {
      const p = posts.get(url.href);
      const n = (reads.get(url.href) ?? 0) + 1;
      reads.set(url.href, n);
      running++;
      maxRunning = Math.max(maxRunning, running);
      try {
        await new Promise((r) => setTimeout(r, p?.delayMs ?? 1));
        if (!p) throw new Error(`no such post ${url.href}`);
        if (n <= (p.failTimes ?? 0)) throw new Error('platform hiccup');
        return {
          caption: p.caption,
          title: null,
          author: p.author ?? '@cookwithmaya',
          thumbnailUrl: 'https://cdn.example/post.jpg',
          durationSeconds: 45,
        };
      } finally {
        running--;
      }
    },
    readVideo: async () => ({ transcript: 'nothing useful said', frames: [] }),
    extract: async (input: ExtractInput) => {
      const caption = input.texts.find((t) => t.label === 'caption')?.body ?? '';
      const at = caption.indexOf(MARK);
      return at >= 0
        ? recipe(caption.slice(0, at).trim() || 'Untitled')
        : { ...recipe('Something'), status: 'no_recipe', ingredients: [], steps: [] };
    },
  };
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dinnershelf-admin-'));
  const app = createApp({ db, importDeps: deps, fetchCover: async () => null, dataDir, stripe: null });

  const as = async (role: Role) => {
    const res = await app.request('/admin/login', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ password: passwordOf(role) }).toString(),
    });
    const cookie = res.headers.get('set-cookie')?.split(';')[0] ?? '';
    if (!cookie) throw new Error(`could not sign in as ${role}`);
    return {
      get: async (p: string) => app.request(p, { headers: { cookie } }),
      post: async (p: string, form: Record<string, string | string[]> = {}) => {
        const body = new URLSearchParams();
        for (const [k, v] of Object.entries(form)) for (const x of ([] as string[]).concat(v)) body.append(k, x);
        return app.request(p, {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        });
      },
      json: async (method: string, p: string, body?: unknown) =>
        app.request(p, {
          method,
          headers: { cookie, 'content-type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
    };
  };

  return {
    db,
    app,
    as,
    posts,
    reads,
    /** Most getPostInfo calls that were running at once. */
    maxRunning: () => maxRunning,
  };
}

/** Waits until a job has nothing queued or parsing (the worker runs in the background). */
export async function untilJobDone(get: (p: string) => Promise<Response>, jobId: string) {
  for (let i = 0; i < 400; i++) {
    const body = (await (await get(`/admin/v1/import-jobs/${jobId}`)).json()) as {
      job: {
        pending: number;
        status: string;
        tasks: { url: string; status: string; attempts: number; rcpId: string | null; error: string | null }[];
      } & Record<string, unknown>;
    };
    if (body.job.pending === 0) return body.job;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('job did not finish');
}
