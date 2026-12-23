import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Recipe } from '@dinnershelf/shared';

import { ChevronRight, Plus } from '@/components/icons';
import { usePageTop, PageBar, PagePill } from '@/components/page-bar';
import { RecipeArt } from '@/components/recipe-art';
import { NewCollectionSheet } from '@/components/new-collection-sheet';
import { Display, Eyebrow } from '@/components/ui';
import { listCollections, listRecipes, type CollectionWithCount } from '@/db/repo';
import { useDbQuery } from '@/db/use-db-query';
import { t, tn } from '@/i18n';
import { recipeMeta, sourceLabel } from '@/lib/format';
import { Columns, Pages } from '@/components/pages';
import { useScreen } from '@/lib/screen';
import { color, font, space, type } from '@/theme';
import { Line } from '@/components/line';

type Smart = 'tiktok' | 'quick' | 'light' | 'cooked';
const SMART: [Smart | null, string, (r: Recipe) => boolean][] = [
  [null, t('All'), () => true],
  ['tiktok', t('From TikTok'), (r) => r.source.platform === 'tiktok'],
  ['quick', t('Under 30 min'), (r) => r.totalMinutes !== null && r.totalMinutes < 30],
  ['light', t('Under 500 kcal'), (r) => r.nutrition !== null && r.nutrition.kcal < 500],
  ['cooked', t('Cooked'), (r) => r.cookedCount > 0],
];

/** "See all": every collection, smart filters across the library, and making a new collection. */
export default function CollectionsScreen() {
  const { create } = useLocalSearchParams<{ create?: string }>();
  const insets = useSafeAreaInsets();
  const pageTop = usePageTop();
  const collections = useDbQuery(listCollections, []);
  const recipes = useDbQuery(listRecipes, []);
  const [smart, setSmart] = useState<Smart | null>(null);
  const [naming, setNaming] = useState(create === '1');
  if (!collections || !recipes) return <View style={styles.screen} />;

  // Only filters that match something; a filter that emptied out falls back to All.
  const pills = SMART.filter(([id, , test]) => id === null || recipes.some(test));
  const active = pills.some(([id]) => id === smart) ? smart : null;
  const current = SMART.find(([id]) => id === active)!;
  const filtered = recipes.filter(current[2]);
  const nameOf = (r: Recipe) => collections.find((c) => r.collectionIds.includes(c.id))?.name ?? t('Library');

  return (
    <View style={styles.screen}>
      <Pages
        top={pageTop}
        bottom={insets.bottom + 40}
        gap={18}
        left={
          <>
            <View style={{ gap: 4 }}>
              <Eyebrow>{tn(collections.length, '{n} collection', '{n} collections')}</Eyebrow>
              <Display fit size={46} italic>
                {t('Collections')}
              </Display>
            </View>

            {pills.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -space.gutter }}
                contentContainerStyle={{ paddingHorizontal: space.gutter, gap: 8 }}
              >
                {pills.map(([id, label, test]) => {
                  const on = id === active;
                  return (
                    <Pressable
                      key={id ?? 'all'}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      onPress={() => setSmart(id)}
                      style={[styles.chip, on && styles.chipOn]}
                    >
                      <Line style={[styles.chipText, on && { color: color.onTonal }]}>{label}</Line>
                      {id && (
                        <Text style={[styles.chipCount, on && { color: color.body }]}>
                          {recipes.filter(test).length}
                        </Text>
                      )}
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </>
        }
        right={
          <>
            {active === null ? (
              <Grid collections={collections} recipes={recipes} onNew={() => setNaming(true)} />
            ) : (
              <View>
                <Line style={[type.small, { paddingBottom: 6 }]}>
                  {tn(filtered.length, '{n} recipe across your library', '{n} recipes across your library')}
                </Line>
                <Columns>
                  {filtered.map((r) => (
                    <Pressable
                      key={r.id}
                      accessibilityRole="button"
                      onPress={() => router.push(`/recipe/${r.id}`)}
                      style={styles.row}
                    >
                      <RecipeArt imageUri={r.imageUri} tone={r.tone} style={styles.rowThumb} />
                      <View style={{ flex: 1, gap: 3 }}>
                        <Line style={type.source}>
                          {nameOf(r)} · {sourceLabel(r)}
                        </Line>
                        <Text style={styles.rowTitle} numberOfLines={2}>
                          {r.title}
                        </Text>
                        <Line style={type.small}>
                          {[recipeMeta(r), r.cookedCount > 0 ? t('Cooked') : null].filter(Boolean).join(' · ')}
                        </Line>
                      </View>
                      <ChevronRight size={16} color={color.borderStrong} />
                    </Pressable>
                  ))}
                </Columns>
              </View>
            )}
          </>
        }
      />
      <PageBar
        label={t('Back to Library')}
        right={<PagePill kind="add" label={t('New')} icon={<Plus size={14} />} onPress={() => setNaming(true)} />}
      />
      <NewCollectionSheet visible={naming} onClose={() => setNaming(false)} />
    </View>
  );
}

function Grid({
  collections,
  recipes,
  onNew,
}: {
  collections: CollectionWithCount[];
  recipes: Recipe[];
  onNew: () => void;
}) {
  // The cover is the newest photo among the collection's recipes.
  const coverOf = (id: string) => recipes.find((r) => r.collectionIds.includes(id) && r.imageUri)?.imageUri ?? null;
  const cells: (CollectionWithCount | 'new')[] = [...collections, 'new'];
  const rows: (CollectionWithCount | 'new')[][] = [];
  const columns = useScreen().broad ? 4 : 2;
  for (let i = 0; i < cells.length; i += columns) rows.push(cells.slice(i, i + columns));
  return (
    <View style={{ gap: 14 }}>
      {rows.map((row, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 12 }}>
          {row.map((c) =>
            c === 'new' ? (
              <Pressable key="new" accessibilityRole="button" onPress={onNew} style={[styles.card, styles.cardNew]}>
                <Plus size={20} />
                <Line style={styles.newText}>{t('New collection')}</Line>
              </Pressable>
            ) : (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                accessibilityLabel={`${c.name}, ${tn(c.recipeCount, '{n} recipe', '{n} recipes')}`}
                onPress={() => router.push(`/collection/${c.id}`)}
                style={styles.card}
              >
                <RecipeArt imageUri={coverOf(c.id)} tone={c.tone} style={styles.cover} />
                <View style={{ gap: 1 }}>
                  <Text style={styles.cardName} numberOfLines={1}>
                    {c.name}
                  </Text>
                  <Line style={type.small}>{tn(c.recipeCount, '{n} recipe', '{n} recipes')}</Line>
                </View>
              </Pressable>
            ),
          )}
          {Array.from({ length: columns - row.length }, (_, k) => (
            <View key={k} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  chip: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: color.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chipOn: { backgroundColor: color.tonal, borderColor: color.tonal },
  chipText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  chipCount: { fontFamily: font.medium, fontSize: 13, color: color.muted },
  card: { flex: 1, gap: 10 },
  cardNew: {
    height: 196,
    borderRadius: 18,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: color.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  cover: {
    overflow: 'hidden',
    height: 150,
    borderTopLeftRadius: 80,
    borderTopRightRadius: 80,
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
  },
  cardName: { fontFamily: font.display, fontSize: 18, color: color.ink },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  rowThumb: { width: 64, height: 64, borderRadius: 32, overflow: 'hidden' },
  rowTitle: { fontFamily: font.display, fontSize: 18, lineHeight: 21, color: color.ink },
  newText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
});
