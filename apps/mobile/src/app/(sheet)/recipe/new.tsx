import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { toneFor, type RecipeDraft } from '@dinnershelf/shared';

import { RecipeEditor } from '@/components/recipe-editor';
import { insertRecipe } from '@/db/repo';
import { t } from '@/i18n';
import { dropDraft, getDraft } from '@/lib/draft-store';
import { saveLocalCover } from '@/lib/images';
import { color, font } from '@/theme';
import { Line } from '@/components/line';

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
      heading={fromImport ? t('Check the recipe') : t('Type it in')}
      initial={pending?.draft ?? EMPTY}
      initialCover={pending?.coverUri ?? null}
      tone={toneFor(id)}
      initialCollectionIds={pending?.collectionIds ?? []}
      saveLabel={t('Save')}
      nutritionDefault={!pending?.draft.nutrition}
      onCancel={() => {
        dropDraft(draftKey);
        router.back();
      }}
      banner={
        fromImport ? (
          <View style={{ padding: 14, borderRadius: 18, backgroundColor: color.surface, gap: 4 }}>
            <Line style={{ fontFamily: font.semibold, fontSize: 14, color: color.ink }}>{t('Recipe found')}</Line>
            <Text style={{ fontFamily: font.body, fontSize: 13, lineHeight: 19, color: color.muted }}>
              {pending!.draft.source.platform === 'cookbook'
                ? t('Read from your photo. Check the amounts, then save.')
                : t('Read from your screenshots. Check the amounts, then save.')}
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
            t('Saved without nutrition'),
            t('Dinner Shelf couldn’t reach the server to estimate calories. Edit the recipe later to try again.'),
          );
        }
      }}
    />
  );
}
