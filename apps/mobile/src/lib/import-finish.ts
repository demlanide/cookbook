import { randomUUID } from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { AppState } from 'react-native';

import type { ImportResponse } from '@dinnershelf/shared';

import { addRecipeToCollections, findRecipeBySourceUrl, insertRecipe } from '@/db/repo';

import { publishImport } from './discover';
import { track } from './events';
import { saveCoverImage } from './images';
import { queueLink, unqueueLink } from './plan';

/**
 * The import screen was closed while a link was still being read: finish it here and save the
 * recipe to the Library (and the collections that were ticked), as if Save had been tapped.
 * A read that never comes back (the phone went offline, iOS paused the app) leaves the link in
 * the import queue; the server keeps what it read, so trying again later is instant.
 */
export function finishInBackground(
  db: SQLiteDatabase,
  url: string,
  reading: Promise<ImportResponse>,
  collectionIds: string[],
) {
  void (async () => {
    let res: ImportResponse;
    try {
      res = await reading;
    } catch {
      await queueLink(db, url);
      return;
    }
    if (!res.ok) {
      // The free imports ran out, or the server had trouble: keep the link to try again.
      if (res.error === 'limit' || res.error === 'failed') await queueLink(db, url);
      return;
    }
    const existing = res.draft.source.url ? await findRecipeBySourceUrl(db, res.draft.source.url) : null;
    if (existing) {
      await addRecipeToCollections(db, existing.id, collectionIds);
    } else {
      const id = randomUUID();
      const imageUri = await saveCoverImage(res.thumbnailUrl, id);
      await insertRecipe(db, res.draft, { id, imageUri, collectionIds, shared: res.shared });
      track('recipe_saved', { rcpId: res.shared?.rcpId });
      publishImport(db, res.draft.source.url);
    }
    await unqueueLink(db, url);
    await tellSaved(res.draft.title);
  })();
}

/** Away from the app: a notification, only if they're already allowed (never asks here). */
async function tellSaved(title: string) {
  if (AppState.currentState === 'active') return;
  const perm = await Notifications.getPermissionsAsync().catch(() => null);
  if (!perm?.granted) return;
  await Notifications.scheduleNotificationAsync({
    content: { title: 'Recipe saved', body: `${title} is in your Library.` },
    trigger: null,
  }).catch(() => undefined);
}
