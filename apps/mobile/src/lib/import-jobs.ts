import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { ImportResponse } from '@dinnershelf/shared';

import { addRecipeToCollections, findRecipeBySourceUrl, insertRecipe } from '@/db/repo';

import { getImportJob, OfflineError, startImportJob } from './api';
import { publishImport } from './discover';
import { track } from './events';
import { saveCoverImage } from './images';
import { queueLink, unqueueLink } from './plan';

/**
 * Links the server reads on its own (POST /import/jobs). The import screen follows the one it
 * started while it's open; once it closes, `collectFinished` saves whatever is ready to the
 * Library, into the collections that were ticked. The phone never has to stay open.
 */

const POLL_MS = 2_000;

/**
 * A link remembered before the server answered: "local:…" until it's handed over. If the screen
 * closed before then, the collector hands it over itself, so "you can close this" holds even when
 * the server was briefly out of reach.
 */
export const localJobId = () => `local:${randomUUID()}`;
const isLocal = (id: string) => id.startsWith('local:');

/** The local stand-in becomes the server's job (same link and collections). */
export async function swapJob(db: SQLiteDatabase, localId: string, jobId: string) {
  await db.runAsync('UPDATE pending_imports SET job_id = ? WHERE job_id = ?', jobId, localId);
}

/** Jobs the open import screen is following, so the background collector leaves them alone. */
const followed = new Set<string>();

export const followJob = (id: string) => followed.add(id);
export const unfollowJob = (id: string) => followed.delete(id);

export async function rememberJob(db: SQLiteDatabase, id: string, url: string, collectionIds: string[]) {
  await db.runAsync(
    `INSERT INTO pending_imports (job_id, url, collection_ids, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (job_id) DO UPDATE SET collection_ids = excluded.collection_ids`,
    id,
    url,
    JSON.stringify(collectionIds),
    new Date().toISOString(),
  );
}

export async function forgetJob(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM pending_imports WHERE job_id = ?', id);
}

export async function pendingJobCount(db: SQLiteDatabase): Promise<number> {
  return (await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM pending_imports'))?.n ?? 0;
}

/** Asks until the job is done; null when `stop()` says the screen moved on, or the job is gone. */
export async function waitForJob(id: string, stop: () => boolean): Promise<ImportResponse | null> {
  for (;;) {
    if (stop()) return null;
    try {
      const job = await getImportJob(id);
      if (!job) return null;
      if (job.status === 'done' && job.result) return job.result;
    } catch (err) {
      // A dropped connection: keep asking; the server keeps reading meanwhile.
      if (!(err instanceof OfflineError)) throw err;
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

/** A recipe that came back while nobody was looking: into the Library, as if Save was tapped. */
export async function saveImported(
  db: SQLiteDatabase,
  res: Extract<ImportResponse, { ok: true }>,
  collectionIds: string[],
) {
  const existing = res.draft.source.url ? await findRecipeBySourceUrl(db, res.draft.source.url) : null;
  if (existing) {
    await addRecipeToCollections(db, existing.id, collectionIds);
    return existing.id;
  }
  const id = randomUUID();
  const imageUri = await saveCoverImage(res.thumbnailUrl, id);
  await insertRecipe(db, res.draft, { id, imageUri, collectionIds, shared: res.shared });
  track('recipe_saved', { rcpId: res.shared?.rcpId });
  publishImport(db, res.draft.source.url);
  return id;
}

let collecting = false;

/** Saves every handed-over link that's ready and nobody is watching. Safe to call often. */
export async function collectFinished(db: SQLiteDatabase) {
  if (collecting) return;
  collecting = true;
  try {
    const rows = await db.getAllAsync<{ job_id: string; url: string; collection_ids: string }>(
      'SELECT * FROM pending_imports ORDER BY created_at',
    );
    for (const row of rows) {
      if (followed.has(row.job_id)) continue;
      let job;
      try {
        if (isLocal(row.job_id)) {
          // Never reached the server: hand it over now.
          job = await startImportJob(row.url);
          if (job.status !== 'done') {
            await swapJob(db, row.job_id, job.id);
            continue;
          }
        } else {
          job = await getImportJob(row.job_id);
        }
      } catch {
        return; // offline: try again later
      }
      if (job && job.status !== 'done') continue;
      const res = job?.result;
      if (res?.ok) {
        await saveImported(db, res, JSON.parse(row.collection_ids) as string[]);
        await unqueueLink(db, row.url);
      } else if (!job || (res && (res.error === 'limit' || res.error === 'failed'))) {
        // Gone, out of free imports or a server hiccup: the link waits in the queue to try again.
        await queueLink(db, row.url);
      }
      await forgetJob(db, row.job_id);
    }
  } finally {
    collecting = false;
  }
}
