import * as AppleAuthentication from 'expo-apple-authentication';
import type { SQLiteDatabase } from 'expo-sqlite';

import { saveSettings, type Account } from '@/db/settings';
import { t } from '@/i18n';

import { request } from './api';
import { GOOGLE_WEB_CLIENT_ID } from './config';
import { forgetSession, getToken, setToken } from './session';
import { queueEverything, resetSync, syncNow } from './sync';

export { getToken } from './session';

async function signedIn(db: SQLiteDatabase, token: string, user: Account) {
  await setToken(token);
  await saveSettings(db, { account: user });
  // This phone's library joins the account: send it all up, then pull the rest.
  await queueEverything(db);
  syncNow(db);
}

export class SignInError extends Error {}

type AuthAnswer = { token: string; user: Account; email: string };

/**
 * Emails a 6-digit code. Returns the address as the server understood it, and, from a local
 * development server without email, the code itself so the app can fill it in.
 */
export async function requestEmailCode(email: string): Promise<{ email: string; devCode: string | null }> {
  const { json } = await request<AuthAnswer & { devCode?: string }>('POST', '/auth/email/start', { body: { email } });
  if (!json?.ok) throw new SignInError(json?.message ? t(json.message) : t('Couldn’t send the code. Try again.'));
  return { email: json.email, devCode: json.devCode ?? null };
}

export async function verifyEmailCode(db: SQLiteDatabase, email: string, code: string) {
  const { json } = await request<AuthAnswer>('POST', '/auth/email/verify', { body: { email, code } });
  if (!json?.ok) throw new SignInError(json?.message ? t(json.message) : t('Couldn’t sign in. Try again.'));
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
    throw new SignInError(t('Apple sign-in didn’t finish. Try again.'));
  }
  if (!credential.identityToken) throw new SignInError(t('Apple didn’t send a sign-in token. Try again.'));
  const name = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' ') || null;
  const { json } = await request<AuthAnswer>('POST', '/auth/apple', {
    body: { identityToken: credential.identityToken, name },
  });
  if (!json?.ok) throw new SignInError(json?.message ? t(json.message) : t('Couldn’t sign in with Apple. Try again.'));
  await signedIn(db, json.token, json.user);
  return true;
}

/**
 * Sign in with Google (Android): the ID token is issued for our web OAuth client, which the server
 * checks. False when the person backs out.
 */
export async function signInWithGoogle(db: SQLiteDatabase): Promise<boolean> {
  const webClientId = GOOGLE_WEB_CLIENT_ID;
  // Loaded here so iOS never touches the native module.
  const { GoogleSignin, isCancelledResponse, isErrorWithCode, statusCodes } =
    await import('@react-native-google-signin/google-signin');
  GoogleSignin.configure({ webClientId });
  let idToken: string | null = null;
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const res = await GoogleSignin.signIn();
    if (isCancelledResponse(res)) return false;
    idToken = res.data.idToken;
  } catch (err) {
    if (isErrorWithCode(err) && err.code === statusCodes.IN_PROGRESS) return false;
    throw new SignInError(t('Google sign-in didn’t finish. Try again.'));
  }
  if (!idToken) throw new SignInError(t('Google didn’t send a sign-in token. Try again.'));
  const { json } = await request<AuthAnswer>('POST', '/auth/google', { body: { idToken } });
  if (!json?.ok) throw new SignInError(json?.message ? t(json.message) : t('Couldn’t sign in with Google. Try again.'));
  await signedIn(db, json.token, json.user);
  return true;
}

/** Forgets the session here. Recipes stay on this iPhone. */
export async function signOut(db: SQLiteDatabase) {
  const token = await getToken();
  if (token) {
    await syncNow(db); // last changes up first
    await request('POST', '/auth/signout', { token }).catch(() => undefined);
  }
  await forgetSession(db);
  await resetSync(db);
}

/** Deletes the account and its backup on the server. Recipes stay on this iPhone. */
export async function deleteAccount(db: SQLiteDatabase) {
  const token = await getToken();
  if (token) {
    const { status } = await request('DELETE', '/me', { token });
    if (status !== 200 && status !== 401) throw new SignInError(t('Couldn’t delete the account. Try again.'));
  }
  await forgetSession(db);
  await resetSync(db);
}
