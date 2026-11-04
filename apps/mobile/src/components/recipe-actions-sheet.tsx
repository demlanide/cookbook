import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Recipe } from '@ladle/shared';

import { Check, Trash } from '@/components/icons';
import { Display, Italic, PrimaryButton, SecondaryButton, Sheet } from '@/components/ui';
import { deleteRecipe, markCooked, unmarkCooked } from '@/db/repo';
import { collectionsLabel } from '@/lib/format';
import { deleteCoverImage } from '@/lib/images';
import { color, font } from '@/theme';

/** The ⋯ menu on a recipe. Edit, share and duplicate arrive with the editor (step 3). */
export function RecipeActionsSheet({
  visible,
  onClose,
  recipe,
  collectionNames,
}: {
  visible: boolean;
  onClose: () => void;
  recipe: Recipe;
  collectionNames: string[];
}) {
  const db = useSQLiteContext();
  const [confirm, setConfirm] = useState(false);

  const close = () => {
    setConfirm(false);
    onClose();
  };

  const lastCooked = recipe.lastCookedAt
    ? new Date(recipe.lastCookedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : null;

  const remove = async () => {
    close();
    await deleteRecipe(db, recipe.id);
    deleteCoverImage(recipe.imageUri);
    router.back();
  };

  return (
    <Sheet visible={visible} onClose={close} label={confirm ? 'Delete recipe?' : 'Recipe actions'}>
      {confirm ? (
        <View style={{ gap: 12, paddingTop: 10 }}>
          <Display size={28}>
            Delete this <Italic>recipe?</Italic>
          </Display>
          <Text style={styles.body}>
            {collectionNames.length > 0
              ? `It also leaves ${collectionsLabel(collectionNames)}. This can’t be undone.`
              : 'This can’t be undone.'}
          </Text>
          <PrimaryButton label="Delete recipe" tone="danger" onPress={remove} style={{ marginTop: 6 }} />
          <SecondaryButton label="Keep it" onPress={() => setConfirm(false)} />
        </View>
      ) : (
        <View>
          <Text style={[styles.body, { paddingVertical: 4 }]} numberOfLines={1}>
            {recipe.title}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => (recipe.cookedCount > 0 ? unmarkCooked(db, recipe.id) : markCooked(db, recipe.id))}
            style={styles.row}
          >
            <Check size={20} strokeWidth={1.8} />
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={styles.label}>
                {recipe.cookedCount > 0
                  ? `Cooked ${recipe.cookedCount} ${recipe.cookedCount === 1 ? 'time' : 'times'}`
                  : 'Mark as cooked'}
              </Text>
              <Text style={styles.note}>
                {recipe.cookedCount > 0
                  ? `${lastCooked ? `Last on ${lastCooked} · ` : ''}tap to undo the last one`
                  : 'Counts toward your cooking history'}
              </Text>
            </View>
          </Pressable>
          {recipe.cookedCount > 0 && (
            <Pressable accessibilityRole="button" onPress={() => markCooked(db, recipe.id)} style={styles.row}>
              <View style={{ width: 20 }} />
              <Text style={[styles.label, { flex: 1 }]}>Cooked it again today</Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() => setConfirm(true)}
            style={[styles.row, { borderBottomWidth: 0 }]}
          >
            <Trash size={20} color={color.accent} />
            <Text style={[styles.label, { color: color.accent, flex: 1 }]}>Delete recipe</Text>
          </Pressable>
          <SecondaryButton label="Cancel" onPress={close} style={{ marginTop: 8 }} />
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { fontFamily: font.body, fontSize: 14, lineHeight: 21, color: color.muted },
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  label: { fontFamily: font.medium, fontSize: 15, color: color.ink },
  note: { fontFamily: font.body, fontSize: 12, color: color.muted },
});
