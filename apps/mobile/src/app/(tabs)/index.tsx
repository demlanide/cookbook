import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Recipe } from '@ladle/shared';

import { ChevronRight, Link as LinkIcon } from '@/components/icons';
import { RecipeArt } from '@/components/recipe-art';
import { TAB_BAR_CLEARANCE } from '@/components/tab-bar';
import { Display, Eyebrow, Italic, PrimaryButton } from '@/components/ui';
import { listCollections, listRecipes } from '@/db/repo';
import { useDbQuery } from '@/db/use-db-query';
import { plural, recipeMeta, sourceLabel } from '@/lib/format';
import { color, font, space, type } from '@/theme';

export default function LibraryScreen() {
  const insets = useSafeAreaInsets();
  const recipes = useDbQuery(listRecipes, []);
  const collections = useDbQuery(listCollections, []);

  if (!recipes || !collections) return <View style={styles.screen} />;

  const [hero, ...rest] = recipes;
  const side = rest.slice(0, 2);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{
        paddingTop: insets.top + 12,
        paddingBottom: TAB_BAR_CLEARANCE,
        paddingHorizontal: space.gutter,
        gap: 20,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <View style={{ gap: 4 }}>
          <Eyebrow>{plural(recipes.length, 'recipe')}</Eyebrow>
          <Display size={50} italic>
            Library
          </Display>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Profile and settings"
          onPress={() => router.push('/profile')}
          style={styles.avatar}
        >
          <Text style={styles.avatarText}>DS</Text>
        </Pressable>
      </View>

      <Pressable accessibilityRole="button" onPress={() => router.push('/import')} style={styles.paste}>
        <LinkIcon />
        <Text style={styles.pasteText}>Paste a link to save a recipe</Text>
        <View style={styles.pasteBtn}>
          <Text style={styles.pasteBtnText}>Import</Text>
        </View>
      </Pressable>

      {recipes.length === 0 ? (
        <EmptyLibrary />
      ) : (
        <>
          {collections.length > 0 && (
            <View style={{ gap: 12 }}>
              <Eyebrow>Collections</Eyebrow>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -space.gutter }}
                contentContainerStyle={{
                  paddingHorizontal: space.gutter,
                  gap: 16,
                  paddingVertical: 4,
                }}
              >
                {collections.map((c) => (
                  <View
                    key={c.id}
                    style={styles.folder}
                    accessible
                    accessibilityLabel={`${c.name}, ${plural(c.recipeCount, 'recipe')}`}
                  >
                    <View style={[styles.folderRing, { borderColor: c.pinned ? color.ink : color.border }]}>
                      <View style={[styles.folderDot, { backgroundColor: c.tone }]} />
                    </View>
                    <Text style={styles.folderName} numberOfLines={2}>
                      {c.name}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          )}

          <View style={{ gap: 12 }}>
            <Display size={26}>
              Recently <Italic>saved</Italic>
            </Display>
            <View style={styles.grid}>
              <Pressable onPress={() => openRecipe(hero.id)} style={{ flex: 1.15 }}>
                <RecipeArt imageUri={hero.imageUri} tone={hero.tone} style={styles.heroCard}>
                  <View style={styles.heroLabel}>
                    <Text style={type.source}>{sourceLabel(hero)}</Text>
                    <Text style={styles.heroTitle} numberOfLines={3}>
                      {hero.title}
                    </Text>
                    <Text style={type.small}>{recipeMeta(hero)}</Text>
                  </View>
                </RecipeArt>
              </Pressable>
              <View style={{ flex: 1, gap: 10 }}>
                {side.map((r) => (
                  <Pressable key={r.id} onPress={() => openRecipe(r.id)} style={{ flex: 1 }}>
                    <RecipeArt imageUri={r.imageUri} tone={r.tone} style={styles.sideCard}>
                      <View style={styles.sideLabel}>
                        <Text style={styles.sideTitle} numberOfLines={2}>
                          {r.title}
                        </Text>
                        {r.nutrition && (
                          <Text style={[type.small, { fontSize: 11 }]}>{Math.round(r.nutrition.kcal)} kcal</Text>
                        )}
                      </View>
                    </RecipeArt>
                  </Pressable>
                ))}
              </View>
            </View>
          </View>

          <View>
            <View style={styles.listHead}>
              <Display size={26}>
                All <Italic>recipes</Italic>
              </Display>
              <Text style={[type.small, { fontSize: 13 }]}>Newest first</Text>
            </View>
            {recipes.map((r) => (
              <RecipeRow key={r.id} recipe={r} />
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
}

function RecipeRow({ recipe: r }: { recipe: Recipe }) {
  return (
    <Pressable onPress={() => openRecipe(r.id)} style={styles.row}>
      <RecipeArt imageUri={r.imageUri} tone={r.tone} style={styles.rowThumb} />
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={type.source}>{sourceLabel(r)}</Text>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {r.title}
        </Text>
        <Text style={type.small}>{recipeMeta(r)}</Text>
      </View>
      <ChevronRight size={16} color={color.borderStrong} />
    </Pressable>
  );
}

function EmptyLibrary() {
  return (
    <View style={{ gap: 14, paddingTop: 12 }}>
      <View style={styles.emptyArch} />
      <Display size={32}>
        Every recipe you save, <Italic>in one place</Italic>
      </Display>
      <Text
        style={{
          fontFamily: font.body,
          fontSize: 15,
          lineHeight: 22,
          color: color.muted,
        }}
      >
        Copy a link in TikTok, Instagram, YouTube or any recipe site and paste it here. Dinner Shelf reads the recipe
        for you.
      </Text>
      <PrimaryButton label="Paste a link" onPress={() => router.push('/import')} />
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginBottom: 8,
    backgroundColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontFamily: font.displayItalic, fontSize: 15, color: color.onInk },
  screen: { flex: 1, backgroundColor: color.bg },
  paste: {
    height: 54,
    borderRadius: 27,
    backgroundColor: color.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 16,
    paddingRight: 6,
  },
  pasteText: {
    flex: 1,
    fontFamily: font.body,
    fontSize: 15,
    color: color.muted,
  },
  pasteBtn: {
    height: 42,
    paddingHorizontal: 18,
    borderRadius: 21,
    backgroundColor: color.ink,
    justifyContent: 'center',
  },
  pasteBtnText: {
    fontFamily: font.medium,
    fontSize: 14,
    letterSpacing: 0.5,
    color: color.onInk,
  },
  folder: { width: 68, alignItems: 'center', gap: 8 },
  folderRing: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 1,
    padding: 2,
  },
  folderDot: { flex: 1, borderRadius: 34 },
  folderName: {
    fontFamily: font.medium,
    fontSize: 12,
    lineHeight: 14,
    textAlign: 'center',
    color: color.ink,
  },
  grid: { flexDirection: 'row', gap: 10, height: 326 },
  heroCard: {
    flex: 1,
    borderTopLeftRadius: 120,
    borderTopRightRadius: 120,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  heroLabel: {
    backgroundColor: color.bg,
    padding: 14,
    gap: 4,
    borderWidth: 1,
    borderTopWidth: 0,
    borderColor: color.line,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
  },
  heroTitle: {
    fontFamily: font.display,
    fontSize: 19,
    lineHeight: 24,
    color: color.ink,
  },
  sideCard: {
    flex: 1,
    borderRadius: 10,
    overflow: 'hidden',
    justifyContent: 'flex-end',
    padding: 8,
  },
  sideLabel: {
    backgroundColor: color.bg,
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    gap: 2,
  },
  sideTitle: {
    fontFamily: font.display,
    fontSize: 15,
    lineHeight: 19,
    color: color.ink,
  },
  listHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    paddingBottom: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  rowThumb: { width: 64, height: 64, borderRadius: 32 },
  rowTitle: {
    fontFamily: font.display,
    fontSize: 18,
    lineHeight: 23,
    color: color.ink,
  },
  emptyArch: {
    height: 180,
    borderTopLeftRadius: 120,
    borderTopRightRadius: 120,
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
    backgroundColor: color.surface,
  },
});

function openRecipe(id: string) {
  router.push(`/recipe/${id}`);
}
