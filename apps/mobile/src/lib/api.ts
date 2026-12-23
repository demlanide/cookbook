import Constants from 'expo-constants';

import type {
  AssistantAnswer,
  AssistantTurn,
  FoodEstimate,
  ImportJob,
  ImportResponse,
  Ingredient,
  Nutrition,
  ProductLabel,
  ProductResult,
  Step,
} from '@dinnershelf/shared';

import { identityHeaders } from './session';

/**
 * The Dinner Shelf server. EXPO_PUBLIC_API_URL wins; in development the app talks to the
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
      headers: { 'content-type': 'application/json', ...(await identityHeaders()) },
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

async function post<T>(
  path: string,
  body: unknown,
  timeoutMs: number,
  method: 'POST' | 'PUT' = 'POST',
): Promise<{ status: number; json: T | null }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(await identityHeaders()) },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    return { status: res.status, json: (await res.json().catch(() => null)) as T | null };
  } catch (err) {
    if (ctrl.signal.aborted) return { status: 504, json: null };
    throw new OfflineError(err instanceof Error ? err.message : String(err));
  } finally {
    clearTimeout(timer);
  }
}

/** Hands a link to the server to read on its own; the answer is a job to come back for. */
export async function startImportJob(url: string): Promise<ImportJob> {
  const { status, json } = await post<{ ok: boolean; job?: ImportJob }>('/import/jobs', { url }, 20_000);
  if (status !== 200 || !json?.job) throw new OfflineError(`HTTP ${status}`);
  return json.job;
}

/** Where a handed-over link is; null when the server doesn't know it (finished long ago). */
export async function getImportJob(id: string): Promise<ImportJob | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(`${API_URL}/import/jobs/${id}`, { headers: await identityHeaders(), signal: ctrl.signal });
    if (res.status === 404) return null;
    const json = (await res.json().catch(() => null)) as { job?: ImportJob } | null;
    if (!res.ok || !json?.job) throw new OfflineError(`HTTP ${res.status}`);
    return json.job;
  } catch (err) {
    if (err instanceof OfflineError) throw err;
    throw new OfflineError(err instanceof Error ? err.message : String(err));
  } finally {
    clearTimeout(timer);
  }
}

/** Screenshots of a post or photos of a cookbook page, as base64 JPEGs. */
export async function importFromImages(kind: 'screenshots' | 'cookbook', images: string[]): Promise<ImportResponse> {
  const { json } = await post<ImportResponse>('/import/images', { kind, images }, 120_000);
  return json ?? { ok: false, error: 'failed', message: 'No answer' };
}

/** The free plan's AI uses ran out; Premium has no limit. */
export type AiLimit = { ok: false; error: 'limit'; message: string; limit?: number; resetsAt?: string };

export type NutritionResult =
  /** `english`: the ingredients' English names, in order, to look allergens up by. */
  { ok: true; nutrition: Nutrition; english?: string[] } | AiLimit | { ok: false; error: 'failed' | 'offline' };

/** Per-serving estimate for a typed-in or edited recipe. One AI use. */
export async function estimateNutrition(input: {
  title: string;
  servings: number;
  ingredients: Ingredient[];
}): Promise<NutritionResult> {
  try {
    const { json } = await post<{
      ok: boolean;
      nutrition?: Nutrition;
      english?: string[];
      error?: string;
      message?: string;
    }>('/nutrition', input, 60_000);
    if (json?.ok && json.nutrition) return { ok: true, nutrition: json.nutrition, english: json.english };
    if (json?.error === 'limit') return json as AiLimit;
    return { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'offline' };
  }
}

export type ApiResult<T> = { status: number; json: (T & { ok?: boolean; error?: string; message?: string }) | null };

/**
 * JSON request to the server with an optional session token. Throws OfflineError when
 * the server can't be reached; any HTTP answer comes back with its status.
 */
export async function request<T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  opts: { body?: unknown; token?: string | null; timeoutMs?: number } = {},
): Promise<ApiResult<T>> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 30_000);
  try {
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(await identityHeaders()),
        ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal,
    });
    return { status: res.status, json: (await res.json().catch(() => null)) as ApiResult<T>['json'] };
  } catch (err) {
    if (ctrl.signal.aborted) return { status: 504, json: null };
    throw new OfflineError(err instanceof Error ? err.message : String(err));
  } finally {
    clearTimeout(timer);
  }
}

export type SwapResult =
  | { ok: true; ingredients: Ingredient[]; steps: Step[]; summary: string; nutrition: Nutrition | null }
  | AiLimit
  | { ok: false; error: 'failed' };

/**
 * Substitutes for ingredients that clash with an allergy or diet, with the steps adjusted and,
 * given the servings, the new nutrition. One AI use. Throws OfflineError when offline.
 */
export async function swapIngredients(input: {
  title: string;
  servings: number;
  ingredients: Ingredient[];
  steps: Step[];
  replace: number[];
  reason: string;
}): Promise<SwapResult> {
  const { json } = await post<SwapResult & { error?: string }>('/swap', input, 60_000);
  if (json?.ok) return { ...json, nutrition: json.nutrition ?? null };
  if (json?.error === 'limit') return json as AiLimit;
  return { ok: false, error: 'failed' };
}

export type FoodResult =
  | { ok: true; estimate: FoodEstimate }
  | AiLimit
  | { ok: false; error: 'not_food' | 'failed' | 'offline'; message: string };

/** Quick add: what's in "2 eggs and toast" or a photo of the plate, with calories and macros. */
export async function estimateFood(text: string, images: string[]): Promise<FoodResult> {
  try {
    const { json } = await post<FoodResult>('/food/estimate', { text, images }, 60_000);
    return json ?? { ok: false, error: 'failed', message: 'No answer' };
  } catch (err) {
    if (err instanceof OfflineError) return { ok: false, error: 'offline', message: 'You’re offline' };
    throw err;
  }
}

/** What's in a pack, by its barcode. Free: nothing here is AI. */
export async function findProduct(code: string): Promise<ProductResult | { ok: false; error: 'offline' }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(`${API_URL}/food/barcode/${code}`, {
      headers: await identityHeaders(),
      signal: ctrl.signal,
    });
    const json = (await res.json().catch(() => null)) as ProductResult | null;
    return json && typeof json.ok === 'boolean' ? json : { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: ctrl.signal.aborted ? 'failed' : 'offline' };
  } finally {
    clearTimeout(timer);
  }
}

export type LabelResult =
  { ok: true; label: ProductLabel } | AiLimit | { ok: false; error: 'unreadable' | 'busy' | 'failed' | 'offline' };

/** Reads a pack nobody has added yet from photos of it. One AI use. */
export async function readLabel(code: string, images: string[]): Promise<LabelResult> {
  try {
    const { json } = await post<LabelResult>(`/food/barcode/${code}/label`, { images }, 60_000);
    return json && typeof json.ok === 'boolean' ? json : { ok: false, error: 'failed' };
  } catch (err) {
    if (err instanceof OfflineError) return { ok: false, error: 'offline' };
    throw err;
  }
}

/** Keeps a pack, so the next scan finds it. Free. */
export async function saveProduct(
  code: string,
  label: ProductLabel,
): Promise<ProductResult | { ok: false; error: 'offline' }> {
  try {
    const { json } = await post<ProductResult>(`/food/barcode/${code}`, label, 15_000, 'PUT');
    return json && typeof json.ok === 'boolean' ? json : { ok: false, error: 'failed' };
  } catch (err) {
    if (err instanceof OfflineError) return { ok: false, error: 'offline' };
    throw err;
  }
}

export type AskResult =
  { ok: true; answer: AssistantAnswer } | AiLimit | { ok: false; error: 'busy' | 'failed' | 'offline' };

/** "Ask anything". Looking something up or logging water is free; the rest is one AI use. */
export async function askAssistant(input: {
  text: string;
  images: string[];
  history: AssistantTurn[];
  diets: string[];
  allergies: string[];
  household: number;
}): Promise<AskResult> {
  try {
    const { json } = await post<AskResult>('/assistant', input, 90_000);
    return json && ('answer' in json || json.error) ? json : { ok: false, error: 'failed' };
  } catch (err) {
    if (err instanceof OfflineError) return { ok: false, error: 'offline' };
    throw err;
  }
}
