import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Recipe } from '@dinnershelf/shared';

import { ChevronLeft, ChevronRight, Plus } from '@/components/icons';
import { RecipeArt } from '@/components/recipe-art';
import { NewCollectionSheet } from '@/components/new-collection-sheet';
import { CircleButton, Display, Eyebrow } from '@/components/ui';
import { listCollections, listRecipes, type CollectionWithCount } from '@/db/repo';
import { useDbQuery } from '@/db/use-db-query';
import { plural, recipeMeta, sourceLabel } from '@/lib/format';
import { color, font, space, type } from '@/theme';

type Smart = 'tiktok' | 'quick' | 'light' | 'cooked';
const SMART: [Smart | null, string, (r: Recipe) => boolean][] = [
  [null, 'All', () => true],
  ['tiktok', 'From TikTok', (r) => r.source.platform === 'tiktok'],
  ['quick', 'Under 30 min', (r) => r.totalMinutes !== null && r.totalMinutes < 30],
  ['light', 'Under 500 kcal', (r) => r.nutrition !== null && r.nutrition.kcal < 500],
  ['cooked', 'Cooked', (r) => r.cookedCount > 0],
];

/** "See all": every collection, smart filters across the library, and making a new collection. */
export default function CollectionsScreen() {
  const { create } = useLocalSearchParams<{ create?: string }>();
  const insets = useSafeAreaInsets();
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
  const nameOf = (r: Recipe) => collections.find((c) => r.collectionIds.includes(c.id))?.name ?? 'Library';

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + 8,
          paddingBottom: insets.bottom + 40,
          paddingHorizontal: space.gutter,
          gap: 18,
        }}
      >
        <View style={styles.header}>
          <CircleButton onPress={() => router.back()} accessibilityLabel="Back to Library">
            <ChevronLeft />
          </CircleButton>
          <Pressable accessibilityRole="button" onPress={() => setNaming(true)} style={styles.newBtn}>
            <Plus size={14} />
            <Text style={styles.newText}>New</Text>
          </Pressable>
        </View>
        <View style={{ gap: 4 }}>
          <Eyebrow>{plural(collections.length, 'collection')}</Eyebrow>
          <Display size={46} italic>
            Collections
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
                  key={label}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => setSmart(id)}
                  style={[styles.chip, on && styles.chipOn]}
                >
                  <Text style={[styles.chipText, on && { color: color.onInk }]}>{label}</Text>
                  {id && (
                    <Text style={[styles.chipCount, on && { color: color.onInkMuted }]}>
                      {recipes.filter(test).length}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        {active === null ? (
          <Grid collections={collections} recipes={recipes} onNew={() => setNaming(true)} />
        ) : (
          <View>
            <Text style={[type.small, { paddingBottom: 6 }]}>
              {plural(filtered.length, 'recipe')} across your library
            </Text>
            {filtered.map((r) => (
              <Pressable
                key={r.id}
                accessibilityRole="button"
                onPress={() => router.push(`/recipe/${r.id}`)}
                style={styles.row}
              >
                <RecipeArt imageUri={r.imageUri} tone={r.tone} style={styles.rowThumb} />
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={type.source}>
                    {nameOf(r)} · {sourceLabel(r)}
                  </Text>
                  <Text style={styles.rowTitle} numberOfLines={2}>
                    {r.title}
                  </Text>
                  <Text style={type.small}>
                    {[recipeMeta(r), r.cookedCount > 0 ? 'Cooked' : null].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <ChevronRight size={16} color={color.borderStrong} />
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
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
  for (let i = 0; i < cells.length; i += 2) rows.push(cells.slice(i, i + 2));
  return (
    <View style={{ gap: 14 }}>
      {rows.map((row, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 12 }}>
          {row.map((c) =>
            c === 'new' ? (
              <Pressable key="new" accessibilityRole="button" onPress={onNew} style={[styles.card, styles.cardNew]}>
                <Plus size={20} />
                <Text style={styles.newText}>New collection</Text>
              </Pressable>
            ) : (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                accessibilityLabel={`${c.name}, ${plural(c.recipeCount, 'recipe')}`}
                onPress={() => router.push(`/collection/${c.id}`)}
                style={styles.card}
              >
                <RecipeArt imageUri={coverOf(c.id)} tone={c.tone} style={styles.cover} />
                <View style={{ gap: 1 }}>
                  <Text style={styles.cardName} numberOfLines={1}>
                    {c.name}
                  </Text>
                  <Text style={type.small}>{plural(c.recipeCount, 'recipe')}</Text>
                </View>
              </Pressable>
            ),
          )}
          {row.length === 1 && <View style={{ flex: 1 }} />}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  header: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  newBtn: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: color.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  newText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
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
  chipOn: { backgroundColor: color.ink, borderColor: color.ink },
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
});
