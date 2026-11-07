import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useRef, useState } from 'react';
import { Alert, Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { SLOT_LABEL, ingredientAmount, parseDay, shortDow, type Recipe } from '@dinnershelf/shared';

import { Check, Copy, Pencil, ShareIcon, Trash } from '@/components/icons';
import { Display, Italic, PrimaryButton, SecondaryButton, Sheet } from '@/components/ui';
import { plannedMealsOf } from '@/db/meals';
import { deleteRecipe, insertRecipe, markCooked, unmarkCooked } from '@/db/repo';
import { useDbQuery } from '@/db/use-db-query';
import { collectionsLabel, plural } from '@/lib/format';
import { deleteCoverImage, saveLocalCover } from '@/lib/images';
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
  const planned = useDbQuery((d) => plannedMealsOf(d, recipe.id), [recipe.id]) ?? [];

  // What to do once the sheet has slid away: iOS can't open the editor, the share sheet or go back
  // while this sheet is still closing (the screen would stop answering).
  const next = useRef<(() => void) | null>(null);
  const close = (then?: () => void) => {
    next.current = then ?? null;
    setConfirm(false);
    onClose();
  };
  const afterClose = () => {
    const then = next.current;
    next.current = null;
    then?.();
  };

  const lastCooked = recipe.lastCookedAt
    ? new Date(recipe.lastCookedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : null;

  const edit = () => close(() => router.push(`/recipe/${recipe.id}/edit`));

  const share = () => close(() => void Share.share({ message: recipeAsText(recipe) }));

  const duplicate = async () => {
    const id = randomUUID();
    await insertRecipe(
      db,
      { ...recipe, title: `${recipe.title} (my version)` },
      {
        id,
        collectionIds: recipe.collectionIds,
        imageUri: saveLocalCover(recipe.imageUri, id),
      },
    );
    close(() => {
      router.push(`/recipe/${id}`);
      router.push(`/recipe/${id}/edit`);
    });
  };

  // Off the screen first (once the sheet has slid away), then out of the library, so the recipe
  // screen never shows a recipe that is gone.
  const remove = () =>
    close(async () => {
      if (router.canGoBack()) router.back();
      try {
        await deleteRecipe(db, recipe.id);
        deleteCoverImage(recipe.imageUri);
      } catch (err) {
        // Shouldn't happen; if it does, say what went wrong instead of silently keeping the recipe.
        Alert.alert('Couldn’t delete the recipe', err instanceof Error ? err.message : String(err));
      }
    });

  return (
    <Sheet
      visible={visible}
      onClose={() => close()}
      afterClose={afterClose}
      label={confirm ? 'Delete recipe?' : 'Recipe actions'}
    >
      {confirm ? (
        <View style={{ gap: 12, paddingTop: 10 }}>
          <Display size={28}>
            Delete this <Italic>recipe?</Italic>
          </Display>
          <Text style={styles.body}>{deleteNote(collectionNames, planned)}</Text>
          <PrimaryButton label="Delete recipe" tone="danger" onPress={remove} style={{ marginTop: 6 }} />
          <SecondaryButton label="Keep it" onPress={() => setConfirm(false)} />
        </View>
      ) : (
        <View>
          <Text style={[styles.body, { paddingVertical: 4 }]} numberOfLines={1}>
            {recipe.title}
          </Text>
          <Pressable accessibilityRole="button" onPress={edit} style={styles.row}>
            <Pencil size={20} />
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={styles.label}>Edit recipe</Text>
              <Text style={styles.note}>Fix amounts, steps, title or photo</Text>
            </View>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={share} style={styles.row}>
            <ShareIcon size={20} />
            <Text style={[styles.label, { flex: 1 }]}>Share recipe</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={duplicate} style={styles.row}>
            <Copy size={20} />
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={styles.label}>Duplicate & tweak</Text>
              <Text style={styles.note}>Keep the original, make your version</Text>
            </View>
          </Pressable>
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
          <SecondaryButton label="Cancel" onPress={() => close()} style={{ marginTop: 8 }} />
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

/** Plain-text version for Messages, Notes or email. Credits the source when there is one. */
function recipeAsText(r: Recipe): string {
  const lines = [r.title, ''];
  if (r.ingredients.length) {
    lines.push(`Ingredients (${r.servings} servings):`);
    for (const i of r.ingredients) {
      const amount = ingredientAmount(i, r.servings, r.servings);
      lines.push(`• ${amount ? `${amount} ` : ''}${i.name}`);
    }
    lines.push('');
  }
  if (r.steps.length) {
    lines.push('Method:');
    r.steps.forEach((s, n) => lines.push(`${n + 1}. ${s.text}`));
    lines.push('');
  }
  if (r.source.url) lines.push(`Original${r.source.author ? ` by ${r.source.author}` : ''}: ${r.source.url}`);
  lines.push('Saved with Dinner Shelf');
  return lines.join('\n');
}

/** "It also leaves Weeknight and 2 planned meals (Mon dinner, Thu lunch). This can’t be undone." */
/** What deleting does: it leaves its collections; planned meals and groceries stay as they are. */
function deleteNote(collections: string[], planned: { day: string; slot: keyof typeof SLOT_LABEL }[]): string {
  const parts: string[] = [];
  if (collections.length) parts.push(`It leaves ${collectionsLabel(collections)}.`);
  if (planned.length) {
    const when = planned
      .slice(0, 3)
      .map((p) => `${shortDow(parseDay(p.day))} ${SLOT_LABEL[p.slot].toLowerCase()}`)
      .join(', ');
    parts.push(
      `${planned.length === 1 ? 'Its planned meal' : `Its ${plural(planned.length, 'planned meal')}`} (${when}${planned.length > 3 ? '…' : ''}) ${planned.length === 1 ? 'stays' : 'stay'} in Meals.`,
    );
  }
  return [...parts, 'This can’t be undone.'].join(' ');
}
