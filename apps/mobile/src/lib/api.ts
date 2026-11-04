import Constants from 'expo-constants';

import type { ImportResponse } from '@ladle/shared';

/**
 * The Ladle server. EXPO_PUBLIC_API_URL wins; in development the app talks to the
 * machine running Metro on port 8787, which also works from a phone on the same Wi-Fi.
 */
export const API_URL =
  process.env.EXPO_PUBLIC_API_URL ?? `http://${Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost'}:8787`;

/** Reading a video can take a minute or two on the server. */
const IMPORT_TIMEOUT_MS = 180_000;

export class OfflineError extends Error {}

export async function importFromLink(url: string): Promise<ImportResponse> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), IMPORT_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
      signal: ctrl.signal,
    });
    if (!res.ok && res.status !== 400) return { ok: false, error: 'failed', message: `HTTP ${res.status}` };
    return (await res.json()) as ImportResponse;
  } catch (err) {
    if (ctrl.signal.aborted) return { ok: false, error: 'failed', message: 'Timed out' };
    throw new OfflineError(err instanceof Error ? err.message : String(err));
  } finally {
    clearTimeout(timer);
  }
}
