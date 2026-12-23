import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useRef, useState } from 'react';
import { Alert, Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { parseDay, type MealSlot, type Recipe } from '@dinnershelf/shared';

import { Check, Copy, Pencil, ShareIcon, Trash } from '@/components/icons';
import { Display, Italic, PrimaryButton, SecondaryButton, Sheet } from '@/components/ui';
import { plannedMealsOf } from '@/db/meals';
import { deleteRecipe, insertRecipe, markCooked, unmarkCooked } from '@/db/repo';
import { useDbQuery } from '@/db/use-db-query';
import { date, gap, rich, t, tn } from '@/i18n';
import { collectionsLabel, ingredientAmount } from '@/lib/format';
import { deleteCoverImage, saveLocalCover } from '@/lib/images';
import { color, font } from '@/theme';
import { Line } from './line';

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

  const lastCooked = recipe.lastCookedAt ? date(recipe.lastCookedAt, { month: 'short', day: 'numeric' }) : null;

  const edit = () => close(() => router.push(`/recipe/${recipe.id}/edit`));

  const share = () => close(() => void Share.share({ message: recipeAsText(recipe) }));

  const duplicate = async () => {
    const id = randomUUID();
    await insertRecipe(
      db,
      { ...recipe, title: t('{title} (my version)', { title: recipe.title }) },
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
        Alert.alert(t('Couldn’t delete the recipe'), err instanceof Error ? err.message : String(err));
      }
    });

  return (
    <Sheet
      visible={visible}
      onClose={() => close()}
      afterClose={afterClose}
      label={confirm ? t('Delete recipe?') : t('Recipe actions')}
    >
      {confirm ? (
        <View style={{ gap: 12, paddingTop: 10 }}>
          <Display fit size={28}>
            {rich(t('Delete this *recipe?*'), (s) => (
              <Italic>{s}</Italic>
            ))}
          </Display>
          <Text style={styles.body}>{deleteNote(collectionNames, planned)}</Text>
          <PrimaryButton label={t('Delete recipe')} tone="danger" onPress={remove} style={{ marginTop: 6 }} />
          <SecondaryButton label={t('Keep it')} onPress={() => setConfirm(false)} />
        </View>
      ) : (
        <View>
          <Text style={[styles.body, { paddingVertical: 4 }]} numberOfLines={1}>
            {recipe.title}
          </Text>
          <Pressable accessibilityRole="button" onPress={edit} style={styles.row}>
            <Pencil size={20} />
            <View style={{ flex: 1, gap: 1 }}>
              <Line style={styles.label}>{t('Edit recipe')}</Line>
              <Line style={styles.note}>{t('Fix amounts, steps, title or photo')}</Line>
            </View>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={share} style={styles.row}>
            <ShareIcon size={20} />
            <Line style={[styles.label, { flex: 1 }]}>{t('Share recipe')}</Line>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={duplicate} style={styles.row}>
            <Copy size={20} />
            <View style={{ flex: 1, gap: 1 }}>
              <Line style={styles.label}>{t('Duplicate & tweak')}</Line>
              <Line style={styles.note}>{t('Keep the original, make your version')}</Line>
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => (recipe.cookedCount > 0 ? unmarkCooked(db, recipe.id) : markCooked(db, recipe.id))}
            style={styles.row}
          >
            <Check size={20} strokeWidth={1.8} />
            <View style={{ flex: 1, gap: 1 }}>
              <Line style={styles.label}>
                {recipe.cookedCount > 0
                  ? tn(recipe.cookedCount, 'Cooked {n} time', 'Cooked {n} times')
                  : t('Mark as cooked')}
              </Line>
              <Line style={styles.note}>
                {recipe.cookedCount > 0
                  ? lastCooked
                    ? t('Last on {date} · tap to undo the last one', { date: lastCooked })
                    : t('tap to undo the last one')
                  : t('Counts toward your cooking history')}
              </Line>
            </View>
          </Pressable>
          {recipe.cookedCount > 0 && (
            <Pressable accessibilityRole="button" onPress={() => markCooked(db, recipe.id)} style={styles.row}>
              <View style={{ width: 20 }} />
              <Line style={[styles.label, { flex: 1 }]}>{t('Cooked it again today')}</Line>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() => setConfirm(true)}
            style={[styles.row, { borderBottomWidth: 0 }]}
          >
            <Trash size={20} color={color.accent} />
            <Line style={[styles.label, { color: color.accent, flex: 1 }]}>{t('Delete recipe')}</Line>
          </Pressable>
          <SecondaryButton label={t('Cancel')} onPress={() => close()} style={{ marginTop: 8 }} />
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
    lines.push(tn(r.servings, 'Ingredients ({n} servings):', 'Ingredients ({n} servings):'));
    for (const i of r.ingredients) {
      const amount = ingredientAmount(i, r.servings, r.servings);
      lines.push(`• ${amount ? `${amount} ` : ''}${i.name}`);
    }
    lines.push('');
  }
  if (r.steps.length) {
    lines.push(t('Method:'));
    r.steps.forEach((s, n) => lines.push(`${n + 1}. ${s.text}`));
    lines.push('');
  }
  const { url, author } = r.source;
  if (url) lines.push(author ? t('Original by {author}: {url}', { author, url }) : t('Original: {url}', { url }));
  lines.push(t('Saved with Dinner Shelf'));
  return lines.join('\n');
}

/** "Mon dinner". */
const MEAL_ON: Record<MealSlot, (day: string) => string> = {
  breakfast: (day) => t('{day} breakfast', { day }),
  lunch: (day) => t('{day} lunch', { day }),
  snack: (day) => t('{day} snack', { day }),
  dinner: (day) => t('{day} dinner', { day }),
};

/** "It also leaves Weeknight and 2 planned meals (Mon dinner, Thu lunch). This can’t be undone." */
/** What deleting does: it leaves its collections; planned meals and groceries stay as they are. */
function deleteNote(collections: string[], planned: { day: string; slot: MealSlot }[]): string {
  const parts: string[] = [];
  if (collections.length > 2)
    parts.push(tn(collections.length, 'It leaves {n} collection.', 'It leaves {n} collections.'));
  else if (collections.length)
    parts.push(t('It leaves {collections}.', { collections: collectionsLabel(collections) }));
  if (planned.length) {
    const when = planned
      .slice(0, 3)
      .map((p) => MEAL_ON[p.slot](date(parseDay(p.day), { weekday: 'short' })))
      .join(', ');
    parts.push(
      tn(planned.length, 'Its planned meal ({when}) stays in Meals.', 'Its {n} planned meals ({when}) stay in Meals.', {
        when: planned.length > 3 ? `${when}…` : when,
      }),
    );
  }
  return [...parts, t('This can’t be undone.')].join(gap);
}
