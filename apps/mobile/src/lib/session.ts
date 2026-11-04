import type { SQLiteDatabase } from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';

import { saveSettings } from '@/db/settings';

const TOKEN_KEY = 'ladle.session';

/** Session token from the keychain, or null when signed out. */
export async function getToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function setToken(token: string) {
  await SecureStore.setItemAsync(TOKEN_KEY, token, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
}

/** The server no longer knows this session (signed out elsewhere, account deleted). */
export async function forgetSession(db: SQLiteDatabase) {
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await saveSettings(db, { account: null });
}
