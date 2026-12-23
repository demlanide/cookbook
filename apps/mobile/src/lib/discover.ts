import { randomUUID } from 'expo-crypto';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';

import type {
  CreatorRequestAction,
  DiscoverCard,
  DiscoverCategory,
  DiscoverHome,
  DiscoverRecipe,
  DiscoverSort,
  EditDetail,
  PlanSlot,
  SourcePlatform,
} from '@dinnershelf/shared';

import { findRecipeBySourceUrl, insertRecipe } from '@/db/repo';
import { getSettings, saveSettings } from '@/db/settings';
import { t } from '@/i18n';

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

// ---------- The cook's diet and allergies ----------

/** "diets=vegan&allergies=peanuts,dairy" from settings; read before each Discover load. */
let dietParams = new URLSearchParams();

async function loadDiet(db: SQLiteDatabase) {
  const { diets, allergies } = await getSettings(db);
  const p = new URLSearchParams();
  if (diets.length) p.set('diets', diets.join(','));
  if (allergies.length) p.set('allergies', allergies.join(','));
  dietParams = p;
}

const withDiet = (path: string) => {
  const extra = dietParams.toString();
  return extra ? `${path}${path.includes('?') ? '&' : '?'}${extra}` : path;
};

// ---------- Creators hidden on this phone ----------

/** The same key the server uses for a creator: "platform:handle", lowercase. */
export const creatorKey = (platform: SourcePlatform, creator: string) => `${platform}:${creator.toLowerCase()}`;

let hidden = new Set<string>();
let hiddenLoaded = false;
let hiddenVersion = 0;
const hiddenListeners = new Set<() => void>();

async function loadHidden(db: SQLiteDatabase) {
  if (hiddenLoaded) return;
  hidden = new Set((await getSettings(db)).hiddenCreators);
  hiddenLoaded = true;
}

/** Leaves a creator's recipes out of Discover on this phone (kept in settings, not synced). */
export async function hideCreator(db: SQLiteDatabase, platform: SourcePlatform, creator: string) {
  await loadHidden(db);
  hidden.add(creatorKey(platform, creator));
  await saveSettings(db, { hiddenCreators: [...hidden] });
  hiddenVersion++;
  for (const l of hiddenListeners) l();
}

const shown = (c: Pick<DiscoverCard, 'platform' | 'creator'>) =>
  !c.creator || !hidden.has(creatorKey(c.platform, c.creator));

export const fetchHome = () =>
  get<DiscoverHome>(withDiet('/discover'), true).then((h) => ({
    ...h,
    trending: h.trending.filter(shown),
    quick: h.quick.filter(shown),
    creators: h.creators.filter((c) => !hidden.has(c.key.toLowerCase())),
  }));

export function fetchList(q: {
  category?: DiscoverCategory;
  /** Only recipes that suit this meal. */
  meal?: PlanSlot;
  sort?: DiscoverSort;
  q?: string;
  creator?: string;
  /** "Use what I have": ingredients at hand. */
  have?: string[];
  /** 40 when left out, 100 at most. */
  limit?: number;
}) {
  const params = new URLSearchParams(dietParams);
  for (const [k, v] of Object.entries(q)) {
    const value = Array.isArray(v) ? v.join(',') : v;
    if (value) params.set(k, String(value));
  }
  return get<{ total: number; items: DiscoverCard[]; categoryCounts?: DiscoverHome['categoryCounts'] }>(
    `/discover/list?${params}`,
  ).then((l) => ({ ...l, items: l.items.filter(shown) }));
}

/** Ingredients Discover's recipes use most, offered as chips in "Use what I have". */
export const fetchIngredients = () =>
  get<{ ingredients: string[] }>('/discover/ingredients').then((r) => r.ingredients);

export const fetchRecipe = (id: string) =>
  get<{ recipe: DiscoverRecipe }>(`/discover/recipes/${id}`).then(({ recipe }) => ({
    ...recipe,
    moreFromCreator: recipe.moreFromCreator.filter(shown),
  }));
export const fetchEdit = (id: string) =>
  get<{ edit: EditDetail }>(withDiet(`/discover/edits/${id}`)).then(({ edit }) => ({
    ...edit,
    recipes: edit.recipes.filter(shown),
  }));

export const REPORT_REASONS = [
  ['offensive', t('Offensive or inappropriate')],
  ['spam', t('Spam or not a recipe')],
  ['wrong_info', t('Wrong or dangerous information')],
  ['copyright', t('Copyright')],
  ['other', t('Something else')],
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number][0];

/** Reports a Discover recipe for the team to look at. Throws OfflineError when offline. */
export async function reportRecipe(id: string, reason: ReportReason, note: string) {
  const { status, json } = await request('POST', `/discover/recipes/${id}/report`, {
    token: await getToken(),
    body: { reason, ...(note.trim() ? { note: note.trim().slice(0, 500) } : {}) },
  });
  if (status !== 200) throw new Error(json?.message ?? t('Couldn’t send that. Try again.'));
}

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
      source: {
        platform: r.platform,
        url: r.sourceUrl,
        author: r.creator,
        ...(r.recipeUrl ? { recipeUrl: r.recipeUrl } : {}),
      },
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
  if (status !== 200) throw new Error(json?.message ?? t('Couldn’t send that. Try again.'));
}

/** Loads remote data for a screen; `reload` retries after an error. */
export function useRemote<T>(load: () => Promise<T>, deps: unknown[]) {
  const db = useSQLiteContext();
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [attempt, setAttempt] = useState(0);
  // Hiding a creator loads Discover again without them.
  const [hiddenSeen, setHiddenSeen] = useState(hiddenVersion);
  useEffect(() => {
    const changed = () => setHiddenSeen(hiddenVersion);
    hiddenListeners.add(changed);
    return () => {
      hiddenListeners.delete(changed);
    };
  }, []);
  useEffect(() => {
    let alive = true;
    Promise.all([loadHidden(db), loadDiet(db)])
      .catch(() => undefined)
      .then(load)
      .then(
        (data) => alive && setState({ data, loading: false }),
        (err) =>
          alive &&
          setState((s) => ({
            data: s.data,
            loading: false,
            error:
              err instanceof OfflineError
                ? t('Can’t reach Dinner Shelf. Check your connection.')
                : t('Couldn’t load this. Try again.'),
          })),
      );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, attempt, hiddenSeen, ...deps]);
  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: undefined }));
    setAttempt((n) => n + 1);
  }, []);
  return { ...state, reload };
}
