import { randomUUID } from 'node:crypto';

import type { ImportJob, ImportResponse } from '@dinnershelf/shared';

import { nowIso, type Db } from './db';

/** Reads one link for someone, as POST /import does: counts it, keeps it, hides internals. */
export type ReadLink = (url: string, subject: string, origin: string) => Promise<ImportResponse>;

type Row = { id: string; subject: string; url: string; origin: string; status: ImportJob['status']; result: string | null };

/** How long a finished job waits for its phone to come back for it. */
const KEEP_DAYS = 14;

/**
 * Links read on the server, a couple at a time, whatever the phone does meanwhile. Kept in the
 * database, so a restart picks up where it stopped.
 */
export class LinkImports {
  private running = 0;
  private queue: string[] = [];

  constructor(
    private db: Db,
    private read: ReadLink,
    private concurrency = 2,
  ) {}

  /** Puts back what a restart interrupted. */
  resume() {
    this.db.prepare(`UPDATE link_imports SET status = 'queued' WHERE status = 'reading'`).run();
    const rows = this.db.prepare(`SELECT id FROM link_imports WHERE status = 'queued' ORDER BY created_at`).all() as {
      id: string;
    }[];
    this.queue.push(...rows.map((r) => r.id));
    this.pump();
  }

  /** A job to read; `done` when the answer is already known (kept recipe, limit reached). */
  add(subject: string, url: string, origin: string, done?: ImportResponse): ImportJob {
    const id = randomUUID();
    const at = nowIso();
    this.db
      .prepare(
        `INSERT INTO link_imports (id, subject, url, origin, status, result, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, subject, url, origin, done ? 'done' : 'queued', done ? JSON.stringify(done) : null, at, at);
    this.forgetOld();
    if (done) return { id, status: 'done', result: done };
    this.queue.push(id);
    this.pump();
    return { id, status: 'queued' };
  }

  get(id: string): ImportJob | null {
    const r = this.db.prepare('SELECT * FROM link_imports WHERE id = ?').get(id) as Row | undefined;
    if (!r) return null;
    return r.status === 'done' && r.result
      ? { id: r.id, status: 'done', result: JSON.parse(r.result) as ImportResponse }
      : { id: r.id, status: r.status };
  }

  /** Links this person handed over that are still being read: they count toward the free limit. */
  openFor(subject: string): number {
    return (
      this.db.prepare(`SELECT count(*) AS n FROM link_imports WHERE subject = ? AND status != 'done'`).get(subject) as {
        n: number;
      }
    ).n;
  }

  /** Resolves once nothing is queued or being read (tests). */
  async idle() {
    while (this.running || this.queue.length) await new Promise((r) => setTimeout(r, 5));
  }

  private pump() {
    while (this.running < this.concurrency && this.queue.length) {
      const id = this.queue.shift()!;
      this.running++;
      void this.run(id).finally(() => {
        this.running--;
        this.pump();
      });
    }
  }

  private async run(id: string) {
    const r = this.db.prepare('SELECT * FROM link_imports WHERE id = ?').get(id) as Row | undefined;
    if (!r || r.status !== 'queued') return;
    this.db.prepare(`UPDATE link_imports SET status = 'reading', updated_at = ? WHERE id = ?`).run(nowIso(), id);
    let result: ImportResponse;
    try {
      result = await this.read(r.url, r.subject, r.origin);
    } catch (err) {
      console.error('link import failed', r.url, err);
      result = { ok: false, error: 'failed', message: 'Something went wrong' };
    }
    this.db
      .prepare(`UPDATE link_imports SET status = 'done', result = ?, updated_at = ? WHERE id = ?`)
      .run(JSON.stringify(result), nowIso(), id);
  }

  private forgetOld() {
    const before = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();
    this.db.prepare(`DELETE FROM link_imports WHERE status = 'done' AND updated_at < ?`).run(before);
  }
}
