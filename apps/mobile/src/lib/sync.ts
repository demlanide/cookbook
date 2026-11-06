import { fetch as expoFetch } from 'expo/fetch';
import type { SQLiteDatabase } from 'expo-sqlite';

import { API_URL, OfflineError, request } from './api';
import { imageFileName, localImageFile } from './images';
import { forgetSession, getToken } from './session';

/**
 * Keeps a signed-in cook's library the same on all their devices.
 * Local changes are noted by triggers in sync_outbox; a sync pushes them, then pulls
 * everything newer from the server. When both sides changed a record, the later edit wins.
 */

/** Synced tables in the order they are applied, so parents arrive before the rows that point to them. */
const KINDS = [
  'settings',
  'recipes',
  'collections',
  'recipe_collections',
  'cook_log',
  'meal_entries',
  'grocery_sources',
  'grocery_items',
  'grocery_marks',
] as const;
type Kind = (typeof KINDS)[number];

const KEYS: Record<Kind, string[]> = {
  settings: ['key'],
  recipes: ['id'],
  collections: ['id'],
  recipe_collections: ['recipe_id', 'collection_id'],
  cook_log: ['id'],
  meal_entries: ['id'],
  grocery_sources: ['id'],
  grocery_items: ['id'],
  grocery_marks: ['key'],
};

const SYNCED_SETTINGS = [
  'diets',
  'allergies',
  'tracking',
  'kcalGoal',
  'macroSplit',
  'body',
  'staples',
  'shareImports',
  'units',
  'trackWater',
  'waterGoal',
  'water',
  'household',
];

type Row = Record<string, unknown>;
type SyncRecord = { kind: Kind; id: string; data: Row | null; deleted: boolean; updatedAt: string };

const keyWhere = (kind: Kind) => KEYS[kind].map((k) => `${k} = ?`).join(' AND ');
const keyValues = (kind: Kind, id: string) => (KEYS[kind].length > 1 ? id.split('|') : [id]);

async function readRecord(db: SQLiteDatabase, kind: Kind, id: string, changedAt: string): Promise<SyncRecord> {
  const row = await db.getFirstAsync<Row>(`SELECT * FROM ${kind} WHERE ${keyWhere(kind)}`, ...keyValues(kind, id));
  if (!row) return { kind, id, data: null, deleted: true, updatedAt: changedAt };
  if (kind === 'recipes') {
    // Photos travel as files; the path on this phone means nothing on another one.
    row.image_file = imageFileName(row.image_uri as string | null);
    row.image_uri = null;
  }
  return { kind, id, data: row, deleted: false, updatedAt: changedAt };
}

const columnCache = new Map<Kind, Set<string>>();
async function columns(db: SQLiteDatabase, kind: Kind) {
  let cols = columnCache.get(kind);
  if (!cols) {
    const info = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${kind})`);
    cols = new Set(info.map((c) => c.name));
    columnCache.set(kind, cols);
  }
  return cols;
}

async function applyRecord(db: SQLiteDatabase, token: string, r: SyncRecord) {
  if (!KINDS.includes(r.kind)) return;
  // A local edit newer than this one wins; it goes up on the next push.
  const pending = await db.getFirstAsync<{ changed_at: string }>(
    'SELECT changed_at FROM sync_outbox WHERE kind = ? AND id = ?',
    r.kind,
    r.id,
  );
  if (pending && pending.changed_at > r.updatedAt) return;

  if (r.deleted || !r.data) {
    await db.runAsync(`DELETE FROM ${r.kind} WHERE ${keyWhere(r.kind)}`, ...keyValues(r.kind, r.id));
    return;
  }
  if (r.kind === 'settings' && !SYNCED_SETTINGS.includes(String(r.data.key))) return;
  const data = { ...r.data };
  if (r.kind === 'recipes') data.image_uri = await fetchImage(token, data.image_file as string | null);
  // Only columns this version of the app knows; names never come from the server unchecked.
  const known = await columns(db, r.kind);
  const cols = Object.keys(data).filter((c) => known.has(c));
  const keys = KEYS[r.kind];
  const updates = cols.filter((c) => !keys.includes(c));
  await db.runAsync(
    `INSERT INTO ${r.kind} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
     ON CONFLICT (${keys.join(', ')}) DO ${updates.length ? `UPDATE SET ${updates.map((c) => `${c} = excluded.${c}`).join(', ')}` : 'NOTHING'}`,
    ...cols.map((c) => data[c] as string | number | null),
  );
}

async function fetchImage(token: string, name: string | null): Promise<string | null> {
  if (!name || !/^[A-Za-z0-9_-]+\.jpg$/.test(name)) return null;
  const file = localImageFile(name);
  if (file.exists) return file.uri;
  try {
    const res = await fetch(`${API_URL}/sync/files/${name}`, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) return null;
    await file.write(new Uint8Array(await res.arrayBuffer()));
    return file.uri;
  } catch {
    return null;
  }
}

async function uploadImage(db: SQLiteDatabase, token: string, name: string | null) {
  if (!name) return;
  if (await db.getFirstAsync('SELECT 1 FROM sync_files WHERE name = ?', name)) return;
  const file = localImageFile(name);
  if (!file.exists) return;
  // expo/fetch sends the file's bytes as they are; React Native's fetch can't send binary bodies.
  const res = await expoFetch(`${API_URL}/sync/files/${name}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'image/jpeg' },
    body: file,
  });
  if (res.ok) await db.runAsync('INSERT OR IGNORE INTO sync_files (name) VALUES (?)', name);
}

export type SyncResult = 'done' | 'signed_out' | 'offline' | 'failed';

let running: Promise<SyncResult> | null = null;

/** Pushes local changes and pulls the account's other changes. Only one sync runs at a time. */
export function syncNow(db: SQLiteDatabase): Promise<SyncResult> {
  running ??= run(db).finally(() => {
    running = null;
  });
  return running;
}

async function run(db: SQLiteDatabase): Promise<SyncResult> {
  const token = await getToken();
  if (!token) return 'signed_out';
  try {
    for (let round = 0; round < 50; round++) {
      const state = await db.getFirstAsync<{ version: number }>('SELECT version FROM sync_state WHERE id = 1');
      const outbox = await db.getAllAsync<{ kind: Kind; id: string; changed_at: string }>(
        'SELECT * FROM sync_outbox ORDER BY changed_at LIMIT 200',
      );
      const changes: SyncRecord[] = [];
      for (const o of outbox) changes.push(await readRecord(db, o.kind, o.id, o.changed_at));
      for (const c of changes)
        if (c.kind === 'recipes') await uploadImage(db, token, c.data?.image_file as string | null);

      const { status, json } = await request<{ version: number; more: boolean; changes: SyncRecord[] }>(
        'POST',
        '/sync',
        {
          token,
          body: { since: state?.version ?? 0, changes },
          timeoutMs: 60_000,
        },
      );
      if (status === 401) {
        await forgetSession(db);
        return 'signed_out';
      }
      if (status !== 200 || !json?.ok) return 'failed';

      // Sent: forget them, unless they changed again meanwhile.
      for (const o of outbox) {
        await db.runAsync(
          'DELETE FROM sync_outbox WHERE kind = ? AND id = ? AND changed_at = ?',
          o.kind,
          o.id,
          o.changed_at,
        );
      }

      const incoming = [...json.changes].sort((a, b) =>
        a.deleted === b.deleted
          ? (KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)) * (a.deleted ? -1 : 1)
          : Number(a.deleted) - Number(b.deleted),
      );
      await db.runAsync('UPDATE sync_state SET applying = 1 WHERE id = 1');
      try {
        for (const r of incoming) {
          try {
            await applyRecord(db, token, r);
          } catch (err) {
            // One bad row (say, pointing at something already deleted) must not stop the rest.
            console.warn('sync: skipped', r.kind, r.id, err);
          }
        }
      } finally {
        await db.runAsync(
          'UPDATE sync_state SET applying = 0, version = ?, last_sync_at = ? WHERE id = 1',
          json.version,
          new Date().toISOString(),
        );
      }

      const left = await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM sync_outbox');
      if (!json.more && !left?.n) return 'done';
    }
    return 'done';
  } catch (err) {
    await db.runAsync('UPDATE sync_state SET applying = 0 WHERE id = 1').catch(() => undefined);
    return err instanceof OfflineError ? 'offline' : 'failed';
  }
}

/** After signing in: send the whole library up once (merged with what the account already has). */
export async function queueEverything(db: SQLiteDatabase) {
  const at = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    for (const kind of KINDS) {
      const id = KEYS[kind].length > 1 ? KEYS[kind].join(` || '|' || `) : KEYS[kind][0];
      const where = kind === 'settings' ? `WHERE key IN (${SYNCED_SETTINGS.map(() => '?').join(', ')})` : '';
      await db.runAsync(
        `INSERT OR IGNORE INTO sync_outbox (kind, id, changed_at) SELECT '${kind}', ${id}, ? FROM ${kind} ${where}`,
        at,
        ...(kind === 'settings' ? SYNCED_SETTINGS : []),
      );
    }
    await db.runAsync('UPDATE sync_state SET version = 0 WHERE id = 1');
    await db.runAsync('DELETE FROM sync_files');
  });
}

/** After signing out: this phone stops syncing; its recipes stay. */
export async function resetSync(db: SQLiteDatabase) {
  await db.execAsync(
    'DELETE FROM sync_outbox; DELETE FROM sync_files; UPDATE sync_state SET version = 0, last_sync_at = NULL WHERE id = 1;',
  );
}

export async function lastSyncedAt(db: SQLiteDatabase): Promise<string | null> {
  const row = await db.getFirstAsync<{ last_sync_at: string | null }>(
    'SELECT last_sync_at FROM sync_state WHERE id = 1',
  );
  return row?.last_sync_at ?? null;
}

export async function pendingChanges(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM sync_outbox');
  return row?.n ?? 0;
}
