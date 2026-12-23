import { Directory, File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { RecipeDraft } from '@dinnershelf/shared';

import { addRecipeToGroceries } from '@/db/groceries';
import { createCollection, getRecipe, insertRecipe, listCollections, listRecipes } from '@/db/repo';
import { lang } from '@/i18n';

import { API_URL } from './api';
import { publishImport } from './discover';
import { track } from './events';
import { saveCoverImage } from './images';
import { localJobId, rememberJob } from './import-jobs';
import { queueLink } from './plan';
import { getDeviceId, getToken } from './session';

/**
 * "Save to Dinner Shelf" in the Share menu runs in its own process. It talks to the app through
 * the app group folder: share/config.json from the app, share/inbox/*.json from the extension.
 */
const GROUP = 'group.com.dinnershelf.app';

function shareFolder(): Directory | null {
  const container = Paths.appleSharedContainers?.[GROUP];
  if (!container) return null;
  const folder = new Directory(container, 'share');
  folder.create({ idempotent: true, intermediates: true });
  return folder;
}

/** What the extension needs: where the server is, who is signed in, and the collections to offer. */
export async function writeShareConfig(db: SQLiteDatabase) {
  const folder = shareFolder();
  if (!folder) return;
  const [collections, recipes, token, deviceId] = await Promise.all([
    listCollections(db),
    listRecipes(db),
    getToken(),
    getDeviceId(),
  ]);
  const config = {
    apiUrl: API_URL,
    token,
    deviceId,
    collections: collections.map((c) => ({ id: c.id, name: c.name, tone: c.tone })),
    lang,
    savedUrls: recipes.flatMap((r) => (r.source.url ? [r.source.url] : [])),
  };
  await new File(folder, 'config.json').write(JSON.stringify(config));
}

type InboxItem =
  | {
      id: string;
      draft: RecipeDraft;
      thumbnailUrl: string | null;
      /** The shared recipe this copy follows, when the server said. */
      shared?: { rcpId: string; version: number } | null;
      collectionIds: string[];
      newCollections: { id: string; name: string; tone: string }[];
      groceries: boolean;
    }
  | { queuedUrl: string }
  /** Closed while the server was still reading: its job (or, never sent, just the link) for the ImportRunner. */
  | { pendingJob: { jobId: string | null; url: string; collectionIds: string[] } };

/** Turns recipes saved from the Share menu into library recipes. Returns how many were added. */
export async function ingestShareInbox(db: SQLiteDatabase): Promise<number> {
  const folder = shareFolder();
  if (!folder) return 0;
  const inbox = new Directory(folder, 'inbox');
  if (!inbox.exists) return 0;
  let added = 0;
  for (const entry of inbox.list()) {
    if (!(entry instanceof File) || !entry.name.endsWith('.json')) continue;
    try {
      const item = JSON.parse(await entry.text()) as InboxItem;
      if ('queuedUrl' in item) {
        await queueLink(db, item.queuedUrl);
      } else if ('pendingJob' in item) {
        const p = item.pendingJob;
        const known = new Set((await listCollections(db)).map((c) => c.id));
        await rememberJob(
          db,
          p.jobId ?? localJobId(),
          p.url,
          p.collectionIds.filter((id) => known.has(id)),
        );
      } else if (!(await getRecipe(db, item.id))) {
        const existing = new Set((await listCollections(db)).map((c) => c.id));
        for (const c of item.newCollections) {
          if (!existing.has(c.id)) await createCollection(db, c.name, { id: c.id, tone: c.tone });
        }
        const imageUri = await saveCoverImage(item.thumbnailUrl, item.id);
        await insertRecipe(db, item.draft, {
          id: item.id,
          imageUri,
          collectionIds: item.collectionIds,
          shared: item.shared ?? undefined,
        });
        track('recipe_saved', { rcpId: item.shared?.rcpId });
        if (item.groceries) {
          const recipe = await getRecipe(db, item.id);
          if (recipe) await addRecipeToGroceries(db, recipe, recipe.servings);
        }
        publishImport(db, item.draft.source.url);
        added++;
      }
      entry.delete();
    } catch (err) {
      // A half-written file is picked up next time; a broken one would block nothing else.
      console.warn('share inbox: skipped', entry.name, err);
    }
  }
  return added;
}
