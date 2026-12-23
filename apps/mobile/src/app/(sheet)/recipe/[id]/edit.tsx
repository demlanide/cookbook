import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Alert, View } from 'react-native';

import { RecipeEditor } from '@/components/recipe-editor';
import { getRecipe, updateRecipe } from '@/db/repo';
import { useDbQuery } from '@/db/use-db-query';
import { t } from '@/i18n';
import { deleteCoverImage, saveLocalCover } from '@/lib/images';
import { ModalBar } from '@/components/modal';
import { color } from '@/theme';

export default function EditRecipeScreen() {
  const db = useSQLiteContext();
  const { id } = useLocalSearchParams<{ id: string }>();
  const recipe = useDbQuery((d) => getRecipe(d, id), [id]);

  if (!recipe)
    return (
      <View style={{ flex: 1, backgroundColor: color.bg }}>
        <ModalBar />
      </View>
    );

  return (
    <RecipeEditor
      key={recipe.id}
      heading={t('Edit recipe')}
      initial={recipe}
      initialCover={recipe.imageUri}
      tone={recipe.tone}
      initialCollectionIds={recipe.collectionIds}
      saveLabel={t('Save')}
      nutritionDefault={!recipe.nutrition}
      onCancel={() => router.back()}
      onSave={async (result) => {
        let imageUri: string | null | undefined;
        if (result.coverUri !== undefined) {
          imageUri = saveLocalCover(result.coverUri, recipe.id);
          if (imageUri) deleteCoverImage(recipe.imageUri);
        }
        await updateRecipe(db, recipe.id, result.draft, {
          imageUri: imageUri ?? undefined,
          collectionIds: result.collectionIds,
        });
        router.back();
        if (result.nutritionMissing) {
          Alert.alert(
            t('Nutrition not updated'),
            t('Dinner Shelf couldn’t reach the server. The old numbers are kept.'),
          );
        }
      }}
    />
  );
}
