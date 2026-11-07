import { File } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { defaultDatabaseDirectory } from 'expo-sqlite';

/**
 * Before the app was called Dinner Shelf, its library file and keychain entries had other names.
 * Phones that ran an early build carry them over once, so nobody loses their recipes or session.
 * The old names live only here.
 */
const EARLIER = 'ladle';

export const DATABASE_NAME = 'dinnershelf.db';

/** Renames the library file (and its journal) before it's opened. Safe to call every launch. */
export function carryOverDatabase() {
  try {
    const dir = String(defaultDatabaseDirectory);
    const base = dir.startsWith('file:') ? dir : `file://${dir}`;
    const next = new File(base, DATABASE_NAME);
    const old = new File(base, `${EARLIER}.db`);
    if (next.exists || !old.exists) return;
    for (const suffix of ['-wal', '-shm']) {
      const part = new File(base, `${EARLIER}.db${suffix}`);
      if (part.exists) part.move(new File(base, `${DATABASE_NAME}${suffix}`));
    }
    old.move(next);
  } catch {
    // Opening the new name then starts an empty library; better than not starting at all.
  }
}

/** A keychain value under its new key, moved from the earlier key the first time it's asked for. */
export async function carriedOverSecret(key: string): Promise<string | null> {
  const value = await SecureStore.getItemAsync(key);
  if (value) return value;
  const earlierKey = key.replace(/^dinnershelf\./, `${EARLIER}.`);
  if (earlierKey === key) return null;
  const earlier = await SecureStore.getItemAsync(earlierKey);
  if (!earlier) return null;
  await SecureStore.setItemAsync(key, earlier, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
  await SecureStore.deleteItemAsync(earlierKey);
  return earlier;
}
