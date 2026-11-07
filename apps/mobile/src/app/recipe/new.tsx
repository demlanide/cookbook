import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { toneFor, type RecipeDraft } from '@dinnershelf/shared';

import { RecipeEditor } from '@/components/recipe-editor';
import { insertRecipe } from '@/db/repo';
import { dropDraft, getDraft } from '@/lib/draft-store';
import { saveLocalCover } from '@/lib/images';
import { color, font } from '@/theme';

const EMPTY: RecipeDraft = {
  title: '',
  source: { platform: 'manual', url: null, author: null },
  totalMinutes: null,
  servings: 2,
  ingredients: [],
  steps: [],
  nutrition: null,
};

/** A new recipe: typed in from scratch, or read from screenshots / a cookbook photo and checked here. */
export default function NewRecipeScreen() {
  const db = useSQLiteContext();
  const { draft: draftKey } = useLocalSearchParams<{ draft?: string }>();
  const [pending] = useState(() => getDraft(draftKey));
  const [id] = useState(() => randomUUID());
  const fromImport = !!pending;

  return (
    <RecipeEditor
      heading={fromImport ? 'Check the recipe' : 'Type it in'}
      initial={pending?.draft ?? EMPTY}
      initialCover={pending?.coverUri ?? null}
      tone={toneFor(id)}
      initialCollectionIds={pending?.collectionIds ?? []}
      saveLabel="Save"
      nutritionDefault={!pending?.draft.nutrition}
      onCancel={() => {
        dropDraft(draftKey);
        router.back();
      }}
      banner={
        fromImport ? (
          <View style={{ padding: 14, borderRadius: 18, backgroundColor: color.surface, gap: 4 }}>
            <Text style={{ fontFamily: font.semibold, fontSize: 14, color: color.ink }}>Recipe found</Text>
            <Text style={{ fontFamily: font.body, fontSize: 13, lineHeight: 19, color: color.muted }}>
              Read from your {pending!.draft.source.platform === 'cookbook' ? 'photo' : 'screenshots'}. Check the
              amounts, then save.
            </Text>
          </View>
        ) : undefined
      }
      onSave={async (result) => {
        const imageUri = saveLocalCover(result.coverUri ?? pending?.coverUri ?? null, id);
        await insertRecipe(db, result.draft, { id, imageUri, collectionIds: result.collectionIds });
        dropDraft(draftKey);
        router.replace(`/recipe/${id}`);
        if (result.nutritionMissing) {
          Alert.alert(
            'Saved without nutrition',
            'Dinner Shelf couldn’t reach the server to estimate calories. Edit the recipe later to try again.',
          );
        }
      }}
    />
  );
}
