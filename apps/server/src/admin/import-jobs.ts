import { randomUUID } from 'node:crypto';

import { detectPlatform, parseRecipeUrl } from '@dinnershelf/shared';

import { keepCover, type FetchCover } from '../covers';
import { nowIso, type Db } from '../db';
import { recordImport } from '../discover';
import { linkKey, rememberLinks, withKnownPages } from '../import-cache';
import { importRecipe, type ImportDeps } from '../import/pipeline';

import { audit } from './audit';
import type { Admin } from './auth';
import { looksLikeNoRecipe, type AccountPost } from './import-account';

/**
 * A4: putting posts into the shared library from the admin. The same parser and dedup as imports
 * from the app; what differs is that nobody's library gets it, and it lands as created_via
 * admin_import, Discover-eligible, waiting in Needs review.
 */

export type KnownRecipe = { rcpId: string; title: string; status: string; saves: number; parsedAt: string };

/** The kept recipe a link leads to, by its normalized key; null when the post is new to us. */
export function knownByLink(db: Db, url: string): KnownRecipe | null {
  const key = linkKey(url);
  if (!key) return null;
  const r = db
    .prepare(
      `SELECT r.rcp_id, r.title, r.status, r.save_count, r.created_at, r.merged_into FROM import_links l
       JOIN discover_recipes r ON r.id = l.recipe_id WHERE l.key = ?`,
    )
    .get(key) as
    | {
        rcp_id: string;
        title: string;
        status: string;
        save_count: number;
        created_at: string;
        merged_into: string | null;
      }
    | undefined;
  if (!r) return null;
  return { rcpId: r.rcp_id, title: r.title, status: r.status, saves: r.save_count, parsedAt: r.created_at };
}

export type ImportOutcome =
  | { kind: 'known'; recipe: KnownRecipe; key: string }
  | { kind: 'created'; recipe: KnownRecipe }
  | { kind: 'updated'; recipe: KnownRecipe }
  | { kind: 'not_recipe'; message: string }
  | { kind: 'error'; error: string; message: string; retry: boolean }
  | { kind: 'invalid'; message: string };

export type ImportEnv = { db: Db; importDeps: ImportDeps; dataDir: string; fetchCover?: FetchCover };

/**
 * One link: already in the library → its rcp_id, not parsed again. Otherwise read it and keep it
 * as an admin import for review.
 */
export async function importLink(env: ImportEnv, admin: Admin | null, url: string): Promise<ImportOutcome> {
  const { db } = env;
  let parsed: URL;
  try {
    parsed = parseRecipeUrl(url);
  } catch (err) {
    return { kind: 'invalid', message: (err as Error).message };
  }
  const known = knownByLink(db, url);
  if (known) return { kind: 'known', recipe: known, key: linkKey(url)! };

  const started = nowIso();
  const result = await importRecipe(parsed.href, withKnownPages(db, env.importDeps));
  if (!result.ok) {
    if (result.error === 'no_recipe') return { kind: 'not_recipe', message: result.message };
    const retry = result.error === 'failed' || result.error === 'unsupported';
    return { kind: 'error', error: result.error, message: result.message, retry };
  }
  const id = recordImport(db, result);
  if (!id) return { kind: 'error', error: 'failed', message: 'The post has no link to keep', retry: false };
  rememberLinks(db, [url, result.draft.source.url ?? '', result.draft.source.recipeUrl ?? ''], id);
  const row = db.prepare('SELECT created_at, status FROM discover_recipes WHERE id = ?').get(id) as {
    created_at: string;
    status: string;
  };
  const created = row.created_at >= started;
  if (created) {
    db.prepare(
      `UPDATE discover_recipes SET created_via = 'admin_import', discover_eligible = 1, status = 'needs_review'
       WHERE id = ?`,
    ).run(id);
  }
  void keepCover(db, env.dataDir, id, result.thumbnailUrl, env.fetchCover);
  const r = db
    .prepare('SELECT rcp_id, title, status, save_count, created_at FROM discover_recipes WHERE id = ?')
    .get(id) as {
    rcp_id: string;
    title: string;
    status: string;
    save_count: number;
    created_at: string;
  };
  const recipe = { rcpId: r.rcp_id, title: r.title, status: r.status, saves: r.save_count, parsedAt: r.created_at };
  audit(db, admin, created ? 'import.create' : 'import.update', { type: 'recipe', id: r.rcp_id }, undefined, {
    url,
    via: result.via,
  });
  return { kind: created ? 'created' : 'updated', recipe };
}

// ---------- Whole account ----------

export type PostLabel = 'new' | 'in_library' | 'not_recipe';
export type LabeledPost = AccountPost & { label: PostLabel; rcpId: string | null };

/** In library (dedup already knows the post), Not a recipe (by the caption alone) or New. */
export function labelPosts(db: Db, posts: AccountPost[]): LabeledPost[] {
  return posts.map((p) => {
    const known = knownByLink(db, p.url);
    if (known) return { ...p, label: 'in_library', rcpId: known.rcpId };
    return { ...p, label: looksLikeNoRecipe(p.caption) ? 'not_recipe' : 'new', rcpId: null };
  });
}

/** Creators who asked us not to import them (A6). */
export function doNotImport(db: Db, platform: string, handle: string): boolean {
  const row = db
    .prepare('SELECT do_not_import FROM creators WHERE platform = ? AND lower(handle) IN (?, ?)')
    .get(platform, handle.toLowerCase(), `@${handle.toLowerCase().replace(/^@/, '')}`) as
    { do_not_import: number } | undefined;
  return row?.do_not_import === 1;
}

export type JobPost = { url: string; id?: string | null; caption?: string | null; thumbnailUrl?: string | null };

/** A job of posts to parse (up to a batch), one task per post. */
export function createJob(
  db: Db,
  admin: Admin,
  job: { mode: 'link' | 'account'; platform?: string | null; handle?: string | null; posts: JobPost[] },
): string {
  const id = randomUUID();
  const at = nowIso();
  db.transaction(() => {
    db.prepare(
      'INSERT INTO import_jobs (id, mode, platform, handle, created_by, created_at, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(id, job.mode, job.platform ?? null, job.handle ?? null, admin.id, at, 'running');
    const task = db.prepare(
      `INSERT INTO import_tasks (id, job_id, post_id, url, caption, thumbnail_url, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'queued', ?)`,
    );
    for (const p of job.posts)
      task.run(randomUUID(), id, p.id ?? null, p.url, p.caption ?? null, p.thumbnailUrl ?? null, at);
  })();
  audit(db, admin, 'import.job', { type: 'import_job', id }, undefined, {
    mode: job.mode,
    platform: job.platform,
    handle: job.handle,
    posts: job.posts.length,
  });
  return id;
}

export type TaskRow = {
  id: string;
  job_id: string;
  post_id: string | null;
  url: string;
  caption: string | null;
  thumbnail_url: string | null;
  status: 'queued' | 'parsing' | 'done' | 'skipped' | 'not_recipe' | 'failed';
  recipe_id: string | null;
  error: string | null;
  attempts: number;
  updated_at: string;
};

export type JobSummary = {
  id: string;
  mode: string;
  platform: string | null;
  handle: string | null;
  by: string | null;
  createdAt: string;
  status: string;
  posts: number;
  parsed: number;
  skipped: number;
  notRecipe: number;
  failed: number;
  pending: number;
};

const SUMMARY = `SELECT j.id, j.mode, j.platform, j.handle, j.created_at, j.status, a.name AS by,
    count(t.id) AS posts,
    sum(t.status = 'done') AS parsed,
    sum(t.status = 'skipped') AS skipped,
    sum(t.status = 'not_recipe') AS not_recipe,
    sum(t.status = 'failed') AS failed,
    sum(t.status IN ('queued', 'parsing')) AS pending
  FROM import_jobs j LEFT JOIN import_tasks t ON t.job_id = j.id LEFT JOIN admin_users a ON a.id = j.created_by`;

type SummaryRow = {
  id: string;
  mode: string;
  platform: string | null;
  handle: string | null;
  created_at: string;
  status: string;
  by: string | null;
  posts: number;
  parsed: number | null;
  skipped: number | null;
  not_recipe: number | null;
  failed: number | null;
  pending: number | null;
};

const toSummary = (r: SummaryRow): JobSummary => ({
  id: r.id,
  mode: r.mode,
  platform: r.platform,
  handle: r.handle,
  by: r.by,
  createdAt: r.created_at,
  status: r.status,
  posts: r.posts,
  parsed: r.parsed ?? 0,
  skipped: r.skipped ?? 0,
  notRecipe: r.not_recipe ?? 0,
  failed: r.failed ?? 0,
  pending: r.pending ?? 0,
});

export function listJobs(db: Db, limit = 20): JobSummary[] {
  return (db.prepare(`${SUMMARY} GROUP BY j.id ORDER BY j.created_at DESC LIMIT ?`).all(limit) as SummaryRow[]).map(
    toSummary,
  );
}

export function jobDetail(
  db: Db,
  id: string,
): (JobSummary & { tasks: (TaskRow & { rcp_id: string | null })[] }) | null {
  const row = db.prepare(`${SUMMARY} WHERE j.id = ? GROUP BY j.id`).get(id) as SummaryRow | undefined;
  if (!row) return null;
  const tasks = db
    .prepare(
      `SELECT t.*, r.rcp_id FROM import_tasks t LEFT JOIN discover_recipes r ON r.id = t.recipe_id
       WHERE t.job_id = ? ORDER BY t.rowid`,
    )
    .all(id) as (TaskRow & { rcp_id: string | null })[];
  return { ...toSummary(row), tasks };
}

// ---------- The worker ----------

export type WorkerOptions = {
  /** Tasks running at once per platform. */
  perPlatform?: number;
  /** Extra tries after a failure. */
  retries?: number;
  /** Pause before a retry, ms. */
  pauseMs?: number;
};

/** What a worker built by the admin routes uses when nothing is passed; tests shorten the pause. */
export const workerDefaults: WorkerOptions = {};

/**
 * Runs import tasks in this process: a few at a time per platform, retries with a pause, and one
 * post's failure never stops the job. Survives a restart: unfinished tasks are picked up again.
 */
export class ImportWorker {
  private running = new Map<string, number>();
  private queue: string[] = [];
  private active = new Set<Promise<void>>();
  private readonly perPlatform: number;
  private readonly retries: number;
  private readonly pauseMs: number;

  constructor(
    private env: ImportEnv,
    opts: WorkerOptions = {},
  ) {
    this.perPlatform = opts.perPlatform ?? workerDefaults.perPlatform ?? 2;
    this.retries = opts.retries ?? workerDefaults.retries ?? 2;
    this.pauseMs = opts.pauseMs ?? workerDefaults.pauseMs ?? 5000;
  }

  /** Puts back what a restart interrupted. */
  resume() {
    this.env.db.prepare(`UPDATE import_tasks SET status = 'queued' WHERE status = 'parsing'`).run();
    const ids = this.env.db.prepare(`SELECT id FROM import_tasks WHERE status = 'queued' ORDER BY rowid`).all() as {
      id: string;
    }[];
    for (const t of ids) this.queue.push(t.id);
    this.pump();
  }

  enqueueJob(jobId: string) {
    const ids = this.env.db
      .prepare(`SELECT id FROM import_tasks WHERE job_id = ? AND status = 'queued' ORDER BY rowid`)
      .all(jobId) as { id: string }[];
    for (const t of ids) this.queue.push(t.id);
    this.pump();
  }

  /** Resolves once nothing is queued or running (tests). */
  async idle() {
    while (this.active.size || this.queue.length) {
      await Promise.race([...this.active, new Promise((r) => setTimeout(r, 5))]);
    }
  }

  private platformOf(taskId: string): string {
    const t = this.env.db.prepare('SELECT url FROM import_tasks WHERE id = ?').get(taskId) as
      { url: string } | undefined;
    try {
      return t ? detectPlatform(parseRecipeUrl(t.url)) : 'website';
    } catch {
      return 'website';
    }
  }

  private pump() {
    for (let i = 0; i < this.queue.length;) {
      const id = this.queue[i];
      const platform = this.platformOf(id);
      if ((this.running.get(platform) ?? 0) >= this.perPlatform) {
        i++;
        continue;
      }
      this.queue.splice(i, 1);
      this.running.set(platform, (this.running.get(platform) ?? 0) + 1);
      const p = this.run(id).finally(() => {
        this.running.set(platform, (this.running.get(platform) ?? 1) - 1);
        this.active.delete(p);
        this.pump();
      });
      this.active.add(p);
    }
  }

  private set(id: string, fields: Partial<Pick<TaskRow, 'status' | 'recipe_id' | 'error' | 'attempts'>>) {
    const keys = Object.keys(fields) as (keyof typeof fields)[];
    this.env.db
      .prepare(`UPDATE import_tasks SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .run(...keys.map((k) => fields[k] ?? null), nowIso(), id);
  }

  private async run(id: string) {
    const { db } = this.env;
    const task = db.prepare('SELECT * FROM import_tasks WHERE id = ?').get(id) as TaskRow | undefined;
    if (!task || task.status !== 'queued') return;
    const job = db.prepare('SELECT created_by FROM import_jobs WHERE id = ?').get(task.job_id) as
      { created_by: string | null } | undefined;
    const admin = job?.created_by
      ? ((db.prepare('SELECT id, email, name, role FROM admin_users WHERE id = ?').get(job.created_by) as
          Admin | undefined) ?? null)
      : null;
    this.set(id, { status: 'parsing' });
    let attempts = task.attempts;
    for (;;) {
      attempts++;
      let outcome: ImportOutcome;
      try {
        outcome = await importLink(this.env, admin, task.url);
      } catch (err) {
        outcome = { kind: 'error', error: 'failed', message: (err as Error).message, retry: true };
      }
      const recipeId = (rcp: string) =>
        (db.prepare('SELECT id FROM discover_recipes WHERE rcp_id = ?').get(rcp) as { id: string }).id;
      if (outcome.kind === 'known') {
        this.set(id, { status: 'skipped', recipe_id: recipeId(outcome.recipe.rcpId), attempts });
      } else if (outcome.kind === 'created' || outcome.kind === 'updated') {
        this.set(id, { status: 'done', recipe_id: recipeId(outcome.recipe.rcpId), attempts, error: null });
      } else if (outcome.kind === 'not_recipe') {
        this.set(id, { status: 'not_recipe', error: outcome.message, attempts });
      } else if (outcome.kind === 'error' && outcome.retry && attempts <= this.retries) {
        this.set(id, { attempts, error: outcome.message });
        await new Promise((r) => setTimeout(r, this.pauseMs));
        continue;
      } else {
        this.set(id, { status: 'failed', error: outcome.message, attempts });
      }
      break;
    }
    this.finishJobIfDone(task.job_id);
  }

  private finishJobIfDone(jobId: string) {
    const { n } = this.env.db
      .prepare(`SELECT count(*) AS n FROM import_tasks WHERE job_id = ? AND status IN ('queued', 'parsing')`)
      .get(jobId) as { n: number };
    if (n === 0) this.env.db.prepare(`UPDATE import_jobs SET status = 'done' WHERE id = ?`).run(jobId);
  }
}
