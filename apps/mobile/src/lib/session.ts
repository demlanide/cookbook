import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';

import { saveSettings } from '@/db/settings';
import { lang } from '@/i18n';

import { carriedOverSecret } from './carry-over';

const TOKEN_KEY = 'dinnershelf.session';
const DEVICE_KEY = 'dinnershelf.device';

let deviceId: string | null = null;

/**
 * A random id for this phone, kept in the keychain so it survives reinstalling the app.
 * Counts free imports for people who aren't signed in. Not linked to the person.
 */
export async function getDeviceId(): Promise<string> {
  if (deviceId) return deviceId;
  try {
    deviceId = await carriedOverSecret(DEVICE_KEY);
    if (!deviceId) {
      deviceId = randomUUID();
      await SecureStore.setItemAsync(DEVICE_KEY, deviceId, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
    }
  } catch {
    deviceId ??= randomUUID();
  }
  return deviceId;
}

/** Headers every call to the server carries: the device, the app's language, and the session when signed in. */
export async function identityHeaders(): Promise<Record<string, string>> {
  const token = await getToken();
  return { 'x-ds-device': await getDeviceId(), 'x-ds-lang': lang, ...(token ? { authorization: `Bearer ${token}` } : {}) };
}

/** Session token from the keychain, or null when signed out. */
export async function getToken(): Promise<string | null> {
  try {
    return await carriedOverSecret(TOKEN_KEY);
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
