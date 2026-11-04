import * as AppleAuthentication from 'expo-apple-authentication';
import type { SQLiteDatabase } from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';

import { saveSettings, type Account } from '@/db/settings';

import { request } from './api';

const TOKEN_KEY = 'ladle.session';

/** Session token from the keychain, or null when signed out. */
export async function getToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    return null;
  }
}

async function signedIn(db: SQLiteDatabase, token: string, user: Account) {
  await SecureStore.setItemAsync(TOKEN_KEY, token, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
  await saveSettings(db, { account: user });
}

export class SignInError extends Error {}

type AuthAnswer = { token: string; user: Account; email: string };

/** Emails a 6-digit code. Returns the address as the server understood it. */
export async function requestEmailCode(email: string): Promise<string> {
  const { json } = await request<AuthAnswer>('POST', '/auth/email/start', { body: { email } });
  if (!json?.ok) throw new SignInError(json?.message ?? 'Couldn’t send the code. Try again.');
  return json.email;
}

export async function verifyEmailCode(db: SQLiteDatabase, email: string, code: string) {
  const { json } = await request<AuthAnswer>('POST', '/auth/email/verify', { body: { email, code } });
  if (!json?.ok) throw new SignInError(json?.message ?? 'Couldn’t sign in. Try again.');
  await signedIn(db, json.token, json.user);
}

/** Native Sign in with Apple. Resolves false when the person cancels. */
export async function signInWithApple(db: SQLiteDatabase): Promise<boolean> {
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });
  } catch (err) {
    if ((err as { code?: string }).code === 'ERR_REQUEST_CANCELED') return false;
    throw new SignInError('Apple sign-in didn’t finish. Try again.');
  }
  if (!credential.identityToken) throw new SignInError('Apple didn’t send a sign-in token. Try again.');
  const name = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' ') || null;
  const { json } = await request<AuthAnswer>('POST', '/auth/apple', {
    body: { identityToken: credential.identityToken, name },
  });
  if (!json?.ok) throw new SignInError(json?.message ?? 'Couldn’t sign in with Apple. Try again.');
  await signedIn(db, json.token, json.user);
  return true;
}

/** Forgets the session here. Recipes stay on this iPhone. */
export async function signOut(db: SQLiteDatabase) {
  const token = await getToken();
  if (token) await request('POST', '/auth/signout', { token }).catch(() => undefined);
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await saveSettings(db, { account: null });
}

/** Deletes the account and its backup on the server. Recipes stay on this iPhone. */
export async function deleteAccount(db: SQLiteDatabase) {
  const token = await getToken();
  if (token) {
    const { status } = await request('DELETE', '/me', { token });
    if (status !== 200 && status !== 401) throw new SignInError('Couldn’t delete the account. Try again.');
  }
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await saveSettings(db, { account: null });
}

/** Called when the server says the session is gone (signed out elsewhere, account deleted). */
export async function forgetSession(db: SQLiteDatabase) {
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await saveSettings(db, { account: null });
}
