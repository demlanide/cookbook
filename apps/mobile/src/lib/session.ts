import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';

import { saveSettings } from '@/db/settings';

const TOKEN_KEY = 'ladle.session';
const DEVICE_KEY = 'ladle.device';

let deviceId: string | null = null;

/**
 * A random id for this phone, kept in the keychain so it survives reinstalling the app.
 * Counts free imports for people who aren't signed in. Not linked to the person.
 */
export async function getDeviceId(): Promise<string> {
  if (deviceId) return deviceId;
  try {
    deviceId = await SecureStore.getItemAsync(DEVICE_KEY);
    if (!deviceId) {
      deviceId = randomUUID();
      await SecureStore.setItemAsync(DEVICE_KEY, deviceId, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
    }
  } catch {
    deviceId ??= randomUUID();
  }
  return deviceId;
}

/** Headers every call to the server carries: the device, and the session when signed in. */
export async function identityHeaders(): Promise<Record<string, string>> {
  const token = await getToken();
  return { 'x-ladle-device': await getDeviceId(), ...(token ? { authorization: `Bearer ${token}` } : {}) };
}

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
