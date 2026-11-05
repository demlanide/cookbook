import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Recipe } from '@ladle/shared';

import { Camera, ChevronRight, Compass, Link as LinkIcon, Pencil, Phone, Plus } from '@/components/icons';
import { NewCollectionSheet } from '@/components/new-collection-sheet';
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
  const [naming, setNaming] = useState(false);

  if (!recipes || !collections) return <View style={styles.screen} />;

  const [hero, ...rest] = recipes;
  const side = rest.slice(0, 2);

  return (
    <>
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
            <View style={{ gap: 12 }}>
              <View style={styles.listHead}>
                <Eyebrow>Collections</Eyebrow>
                <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push('/collections')}>
                  <Text style={type.link}>See all</Text>
                </Pressable>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -space.gutter }}
                contentContainerStyle={{ paddingHorizontal: space.gutter, gap: 16, paddingVertical: 4 }}
              >
                {collections.map((c) => (
                  <Pressable
                    key={c.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${c.name}, ${plural(c.recipeCount, 'recipe')}`}
                    onPress={() => router.push(`/collection/${c.id}`)}
                    style={styles.folder}
                  >
                    <View style={[styles.folderRing, { borderColor: c.pinned ? color.ink : color.border }]}>
                      <View style={[styles.folderDot, { backgroundColor: c.tone }]} />
                    </View>
                    <Text style={styles.folderName} numberOfLines={2}>
                      {c.name}
                    </Text>
                  </Pressable>
                ))}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="New collection"
                  onPress={() => setNaming(true)}
                  style={styles.folder}
                >
                  <View style={[styles.folderRing, styles.folderNew]}>
                    <Plus size={18} />
                  </View>
                  <Text style={styles.folderName}>New</Text>
                </Pressable>
              </ScrollView>
            </View>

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
      {/* Right here over the library, then straight into the new collection. */}
      <NewCollectionSheet visible={naming} onClose={() => setNaming(false)} />
    </>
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
  const ways: [ReactNode, string, () => void][] = [
    [
      <Phone key="p" size={20} />,
      'From screenshots',
      () => router.push({ pathname: '/import', params: { mode: 'photos' } }),
    ],
    [
      <Camera key="c" size={20} />,
      'Scan a cookbook page',
      () => router.push({ pathname: '/import', params: { mode: 'cookbook' } }),
    ],
    [<Pencil key="t" size={20} />, 'Type in a family recipe', () => router.push('/recipe/new')],
    [<Compass key="d" size={20} />, 'Browse ideas in Discover', () => router.navigate('/discover')],
  ];
  return (
    <View style={{ gap: 20 }}>
      <View style={styles.emptyCard}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.emptyArt}>
          <View style={[styles.emptyArch, styles.emptyArchDashed]} />
          <View
            style={[
              styles.emptyArch,
              { width: 56, height: 80, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: '#C98F6B' },
            ]}
          />
          <View style={[styles.emptyArch, styles.emptyArchDashed]} />
        </View>
        <Display size={26} style={{ textAlign: 'center' }}>
          Save your <Italic>first recipe</Italic>
        </Display>
        <Text style={[type.small, { fontSize: 13, lineHeight: 19, textAlign: 'center' }]}>
          Think of one you keep rewatching on TikTok or Instagram. Copy its link and paste it here.
        </Text>
        <PrimaryButton
          label="Paste a link"
          icon={<LinkIcon size={16} color={color.onInk} />}
          onPress={() => router.push('/import')}
          style={{ alignSelf: 'stretch', height: 52 }}
        />
      </View>
      <View>
        <Eyebrow style={{ paddingBottom: 4 }}>Other ways</Eyebrow>
        {ways.map(([icon, label, go], i) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            onPress={go}
            style={[styles.wayRow, i === ways.length - 1 && { borderBottomWidth: 0 }]}
          >
            {icon}
            <Text style={[type.body, { flex: 1 }]}>{label}</Text>
            <ChevronRight size={16} color={color.borderStrong} />
          </Pressable>
        ))}
      </View>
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
  emptyCard: {
    paddingVertical: 22,
    paddingHorizontal: 20,
    borderRadius: 28,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: color.borderStrong,
    alignItems: 'center',
    gap: 10,
  },
  emptyArt: { flexDirection: 'row', gap: 8, alignItems: 'flex-end' },
  emptyArch: {
    width: 46,
    height: 64,
    borderTopLeftRadius: 23,
    borderTopRightRadius: 23,
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
  },
  emptyArchDashed: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.borderStrong },
  wayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 56,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  folderNew: {
    borderStyle: 'dashed',
    borderColor: color.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

function openRecipe(id: string) {
  router.push(`/recipe/${id}`);
}
