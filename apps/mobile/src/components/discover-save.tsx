import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert } from 'react-native';

import type { DiscoverCard, DiscoverRecipe } from '@dinnershelf/shared';

import { CollectionsSheet } from '@/components/collections-sheet';
import { listRecipes } from '@/db/repo';
import { useDbQuery } from '@/db/use-db-query';
import { t } from '@/i18n';
import { fetchRecipe, saveFromDiscover } from '@/lib/discover';

/**
 * "Save to collection" for Discover: picks collections, then keeps a copy in the library.
 * Already saved recipes open from the library instead.
 */
export function useDiscoverSave() {
  const db = useSQLiteContext();
  const recipes = useDbQuery(listRecipes, []);
  const [target, setTarget] = useState<DiscoverRecipe | null>(null);
  const savedIds = new Map((recipes ?? []).filter((r) => r.source.url).map((r) => [r.source.url!, r.id]));

  const savedId = (c: Pick<DiscoverCard, 'sourceUrl'>) => savedIds.get(c.sourceUrl) ?? null;

  const save = async (c: DiscoverCard | DiscoverRecipe) => {
    const local = savedId(c);
    if (local) return router.push(`/recipe/${local}`);
    try {
      setTarget('ingredients' in c ? c : await fetchRecipe(c.id));
    } catch {
      Alert.alert(t('Couldn’t open this recipe'), t('Check your connection and try again.'));
    }
  };

  const sheet = (
    <CollectionsSheet
      visible={target !== null}
      onClose={() => setTarget(null)}
      recipeTitle={target?.title ?? ''}
      current={[]}
      onSave={async (ids) => {
        if (target) await saveFromDiscover(db, target, ids);
      }}
    />
  );

  return { save, savedId, sheet };
}
