import type { SQLiteDatabase } from 'expo-sqlite';

import { request } from './api';

export type Plan = {
  premium: boolean;
  status: string | null;
  trialEnd: string | null;
  renewsAt: string | null;
  cancelAtPeriodEnd: boolean;
  /** Billed by the year or by the month; null on the free plan or a gift. */
  interval?: 'year' | 'month' | null;
  /** Who bills it, and so where it's managed; null on the free plan or a gift. */
  provider?: 'stripe' | 'apple' | null;
  importsUsed: number;
  importLimit: number | null;
  resetsAt: string;
};

/** This month's imports and Premium status, from the server. Null when offline. */
export async function fetchPlan(): Promise<Plan | null> {
  try {
    const { status, json } = await request<{ plan: Plan }>('GET', '/plan');
    return status === 200 && json?.ok ? json.plan : null;
  } catch {
    return null;
  }
}

/** "Dec 1". */
export const shortDay = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

// ---------- Links waiting for next month's free imports ----------

export async function queueLink(db: SQLiteDatabase, url: string) {
  await db.runAsync('INSERT OR IGNORE INTO import_queue (url, added_at) VALUES (?, ?)', url, new Date().toISOString());
}

export async function listQueue(db: SQLiteDatabase): Promise<string[]> {
  const rows = await db.getAllAsync<{ url: string }>('SELECT url FROM import_queue ORDER BY added_at');
  return rows.map((r) => r.url);
}

export async function unqueueLink(db: SQLiteDatabase, url: string) {
  await db.runAsync('DELETE FROM import_queue WHERE url = ?', url);
}
