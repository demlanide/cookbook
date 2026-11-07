import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';

import type {
  CreatorRequestAction,
  DiscoverCard,
  DiscoverCategory,
  DiscoverHome,
  DiscoverRecipe,
  DiscoverSort,
  EditDetail,
} from '@dinnershelf/shared';

import { findRecipeBySourceUrl, insertRecipe } from '@/db/repo';
import { getSettings } from '@/db/settings';

import { track } from './events';
import { getToken } from './session';
import { OfflineError, request } from './api';
import { saveCoverImage } from './images';

async function get<T>(path: string, withToken = false): Promise<T> {
  const token = withToken ? await getToken() : null;
  const { status, json } = await request<T>('GET', path, { token });
  if (status !== 200 || !json?.ok) throw new Error(json?.message ?? `HTTP ${status}`);
  return json;
}

export const fetchHome = () => get<DiscoverHome>('/discover', true);

export function fetchList(q: {
  category?: DiscoverCategory;
  sort?: DiscoverSort;
  q?: string;
  creator?: string;
  /** "Use what I have": ingredients at hand. */
  have?: string[];
}) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    const value = Array.isArray(v) ? v.join(',') : v;
    if (value) params.set(k, value);
  }
  return get<{ total: number; items: DiscoverCard[]; categoryCounts?: DiscoverHome['categoryCounts'] }>(
    `/discover/list?${params}`,
  );
}

/** Ingredients Discover's recipes use most, offered as chips in "Use what I have". */
export const fetchIngredients = () =>
  get<{ ingredients: string[] }>('/discover/ingredients').then((r) => r.ingredients);

export const fetchRecipe = (id: string) =>
  get<{ recipe: DiscoverRecipe }>(`/discover/recipes/${id}`).then((r) => r.recipe);
export const fetchEdit = (id: string) => get<{ edit: EditDetail }>(`/discover/edits/${id}`).then((r) => r.edit);

/**
 * After saving a recipe imported from a public link: it goes live in Discover with credit.
 * Skipped when the cook turned sharing off. Never blocks or fails the save.
 */
export async function publishImport(db: SQLiteDatabase, sourceUrl: string | null) {
  if (!sourceUrl) return;
  try {
    if (!(await getSettings(db)).shareImports) return;
    await request('POST', '/discover/publish', { body: { url: sourceUrl } });
  } catch {
    // Offline or server down: the recipe is saved either way.
  }
}

/** Saves a copy into the library. Returns the new recipe id. */
export async function saveFromDiscover(
  db: SQLiteDatabase,
  r: DiscoverRecipe,
  collectionIds: string[],
  /** Saved from inside a Discover collection: counts toward its saves. */
  from: { collectionId?: string } = {},
): Promise<string> {
  const existing = await findRecipeBySourceUrl(db, r.sourceUrl);
  if (existing) return existing.id;
  const id = randomUUID();
  const imageUri = await saveCoverImage(r.imageUrl, id);
  await insertRecipe(
    db,
    {
      title: r.title,
      source: { platform: r.platform, url: r.sourceUrl, author: r.creator },
      totalMinutes: r.totalMinutes,
      servings: r.servings,
      ingredients: r.ingredients,
      steps: r.steps,
      nutrition: r.nutrition,
    },
    { id, imageUri, collectionIds, shared: r.rcpId ? { rcpId: r.rcpId, version: r.version ?? 1 } : undefined },
  );
  request('POST', `/discover/recipes/${r.id}/save`, {
    body: from.collectionId ? { collection: from.collectionId } : {},
  }).catch(() => undefined);
  track('recipe_saved', { rcpId: r.rcpId, collectionId: from.collectionId });
  return id;
}

export async function setFollow(creator: string, on: boolean): Promise<boolean> {
  const token = await getToken();
  if (!token) return false;
  const { status } = await request('POST', '/discover/follow', { token, body: { creator, on } });
  return status === 200;
}

export async function sendCreatorRequest(
  id: string,
  body: { action: CreatorRequestAction; creditTo: string | null; email: string },
) {
  const { status, json } = await request('POST', `/discover/recipes/${id}/creator-request`, { body });
  if (status !== 200) throw new Error(json?.message ?? 'Couldn’t send that. Try again.');
}

/** Loads remote data for a screen; `reload` retries after an error. */
export function useRemote<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    load().then(
      (data) => alive && setState({ data, loading: false }),
      (err) =>
        alive &&
        setState((s) => ({
          data: s.data,
          loading: false,
          error:
            err instanceof OfflineError
              ? 'Can’t reach Dinner Shelf. Check your connection.'
              : 'Couldn’t load this. Try again.',
        })),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, ...deps]);
  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: undefined }));
    setAttempt((n) => n + 1);
  }, []);
  return { ...state, reload };
}
