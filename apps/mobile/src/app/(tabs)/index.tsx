import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Recipe } from '@dinnershelf/shared';

import { Camera, ChevronRight, Compass, Link as LinkIcon, Pencil, Phone, Plus, Search } from '@/components/icons';
import { NewCollectionSheet } from '@/components/new-collection-sheet';
import { RecipeArt } from '@/components/recipe-art';
import { Pages } from '@/components/pages';
import { useTabClearance } from '@/components/tab-bar';
import { TabHeader } from '@/components/tab-header';
import { CircleButton, Display, Eyebrow, Italic, PrimaryButton } from '@/components/ui';
import { listCollections, listRecipes } from '@/db/repo';
import { useDbQuery } from '@/db/use-db-query';
import { num, rich, t, tn } from '@/i18n';
import { recipeMeta, sourceLabel } from '@/lib/format';
import { useScreen } from '@/lib/screen';
import { color, font, space, type } from '@/theme';
import { Line } from '@/components/line';

export default function LibraryScreen() {
  const insets = useSafeAreaInsets();
  const clearance = useTabClearance();
  const { pages, broad } = useScreen();
  const recipes = useDbQuery(listRecipes, []);
  const collections = useDbQuery(listCollections, []);
  const [naming, setNaming] = useState(false);

  if (!recipes || !collections) return <View style={styles.screen} />;

  const [hero, ...rest] = recipes;
  const side = rest.slice(0, 2);

  return (
    <>
      <Pages
        top={insets.top + 12}
        bottom={clearance}
        gap={20}
        left={
          <>
            <TabHeader
              eyebrow={tn(recipes.length, '{n} recipe', '{n} recipes')}
              title={t('Library')}
              actions={
                recipes.length > 0 && (
                  <CircleButton accessibilityLabel={t('Search your recipes')} onPress={() => router.push('/search')}>
                    <Search size={18} />
                  </CircleButton>
                )
              }
            />

            <Pressable accessibilityRole="button" onPress={() => router.push('/import')} style={styles.paste}>
              <LinkIcon />
              <Line style={styles.pasteText}>{t('Paste a link to save a recipe')}</Line>
              <View style={styles.pasteBtn}>
                <Line style={styles.pasteBtnText}>{t('Import')}</Line>
              </View>
            </Pressable>

            {recipes.length > 0 && (
              <>
                <View style={{ gap: 12 }}>
                  <View style={styles.listHead}>
                    <Eyebrow>{t('Collections')}</Eyebrow>
                    <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push('/collections')}>
                      <Line style={type.link}>{t('See all')}</Line>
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
                        accessibilityLabel={`${c.name}, ${tn(c.recipeCount, '{n} recipe', '{n} recipes')}`}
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
                      accessibilityLabel={t('New collection')}
                      onPress={() => setNaming(true)}
                      style={styles.folder}
                    >
                      <View style={[styles.folderRing, styles.folderNew]}>
                        <Plus size={18} />
                      </View>
                      <Line style={styles.folderName}>{t('New')}</Line>
                    </Pressable>
                  </ScrollView>
                </View>

                <View style={{ gap: 12 }}>
                  <Display fit size={26}>
                    {rich(t('Recently *saved*'), (s) => (
                      <Italic>{s}</Italic>
                    ))}
                  </Display>
                  <View style={styles.grid}>
                    <Pressable onPress={() => openRecipe(hero.id)} style={{ flex: 1.15 }}>
                      <RecipeArt imageUri={hero.imageUri} tone={hero.tone} style={styles.heroCard}>
                        <View style={styles.heroLabel}>
                          <Line style={type.source}>{sourceLabel(hero)}</Line>
                          <Text style={styles.heroTitle} numberOfLines={3}>
                            {hero.title}
                          </Text>
                          <Line style={type.small}>{recipeMeta(hero)}</Line>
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
                                <Line style={[type.small, { fontSize: 11 }]}>
                                  {t('{n} kcal', { n: num(Math.round(r.nutrition.kcal)) })}
                                </Line>
                              )}
                            </View>
                          </RecipeArt>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                </View>
              </>
            )}
          </>
        }
        right={
          recipes.length === 0 ? (
            <EmptyLibrary />
          ) : (
            <View>
              <View style={styles.listHead}>
                <Display fit size={26}>
                  {rich(t('All *recipes*'), (s) => (
                    <Italic>{s}</Italic>
                  ))}
                </Display>
                <Line style={[type.small, { fontSize: 13 }]}>{t('Newest first')}</Line>
              </View>
              {pages || broad ? (
                <RecipeCards recipes={recipes} columns={pages ? 2 : 4} />
              ) : (
                recipes.map((r) => <RecipeRow key={r.id} recipe={r} />)
              )}
            </View>
          )
        }
      />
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
        <Line style={type.source}>{sourceLabel(r)}</Line>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {r.title}
        </Text>
        <Line style={type.small}>{recipeMeta(r)}</Line>
      </View>
      <ChevronRight size={16} color={color.borderStrong} />
    </Pressable>
  );
}

/** The same recipes with bigger photos, where there is room for them. */
function RecipeCards({ recipes, columns }: { recipes: Recipe[]; columns: number }) {
  const rows: Recipe[][] = [];
  for (let i = 0; i < recipes.length; i += columns) rows.push(recipes.slice(i, i + columns));
  return (
    <View style={{ gap: 20, paddingTop: 6 }}>
      {rows.map((row) => (
        <View key={row[0].id} style={{ flexDirection: 'row', gap: 12 }}>
          {row.map((r) => (
            <Pressable
              key={r.id}
              accessibilityRole="button"
              onPress={() => openRecipe(r.id)}
              style={{ flex: 1, gap: 8 }}
            >
              <RecipeArt imageUri={r.imageUri} tone={r.tone} style={styles.cardArt} />
              <View style={{ gap: 2 }}>
                <Text style={styles.cardTitle} numberOfLines={2}>
                  {r.title}
                </Text>
                <Line style={type.small}>{recipeMeta(r)}</Line>
              </View>
            </Pressable>
          ))}
          {Array.from({ length: columns - row.length }, (_, i) => (
            <View key={i} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );
}

function EmptyLibrary() {
  const ways: [ReactNode, string, () => void][] = [
    [
      <Phone key="p" size={20} />,
      t('From screenshots'),
      () => router.push({ pathname: '/import', params: { mode: 'photos' } }),
    ],
    [
      <Camera key="c" size={20} />,
      t('Scan a cookbook page'),
      () => router.push({ pathname: '/import', params: { mode: 'cookbook' } }),
    ],
    [<Pencil key="t" size={20} />, t('Type in a family recipe'), () => router.push('/recipe/new')],
    [<Compass key="d" size={20} />, t('Browse ideas in Discover'), () => router.navigate('/discover')],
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
        <Display size={26} style={{ textAlign: 'center' }} fit>
          {rich(t('Save your *first recipe*'), (s) => (
            <Italic>{s}</Italic>
          ))}
        </Display>
        <Text style={[type.small, { fontSize: 13, lineHeight: 19, textAlign: 'center' }]}>
          {t('Think of one you keep rewatching on TikTok or Instagram. Copy its link and paste it here.')}
        </Text>
        <PrimaryButton
          label={t('Paste a link')}
          icon={<LinkIcon size={16} color={color.onInk} />}
          onPress={() => router.push('/import')}
          style={{ alignSelf: 'stretch', height: 52 }}
        />
      </View>
      <View>
        <Eyebrow style={{ paddingBottom: 4 }}>{t('Other ways')}</Eyebrow>
        {ways.map(([icon, label, go], i) => (
          <Pressable
            key={i}
            accessibilityRole="button"
            onPress={go}
            style={[styles.wayRow, i === ways.length - 1 && { borderBottomWidth: 0 }]}
          >
            {icon}
            <Line style={[type.body, { flex: 1 }]}>{label}</Line>
            <ChevronRight size={16} color={color.borderStrong} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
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
    backgroundColor: color.tonal,
    justifyContent: 'center',
  },
  pasteBtnText: {
    fontFamily: font.medium,
    fontSize: 14,
    letterSpacing: 0.5,
    color: color.onTonal,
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
  cardArt: { height: 150, borderRadius: 14, overflow: 'hidden' },
  cardTitle: { fontFamily: font.display, fontSize: 17, lineHeight: 21, color: color.ink },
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
