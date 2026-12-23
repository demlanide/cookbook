import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Collection, Recipe } from '@dinnershelf/shared';

import { ChevronRight, Close, Search } from '@/components/icons';
import { RecipeArt } from '@/components/recipe-art';
import { Display, Eyebrow, Segmented } from '@/components/ui';
import { listCollections, listRecipes } from '@/db/repo';
import { TopFade } from '@/components/top-fade';
import { useDbQuery } from '@/db/use-db-query';
import { commas, t, tn } from '@/i18n';
import { recipeMeta, sourceLabel } from '@/lib/format';
import { commonIngredients, norm, searchByIngredients, searchText } from '@/lib/library-search';
import { Columns, Pages } from '@/components/pages';
import { useTop } from '@/lib/screen';
import { color, font, space, type } from '@/theme';
import { Line } from '@/components/line';

type Mode = 'text' | 'have';
type FilterDef = { id: string; label: string; test: (r: Recipe) => boolean };

const BASE_FILTERS: FilterDef[] = [
  { id: 'quick', label: t('Under 30 min'), test: (r) => r.totalMinutes !== null && r.totalMinutes < 30 },
  { id: 'light', label: t('Under 500 kcal'), test: (r) => r.nutrition !== null && r.nutrition.kcal < 500 },
  { id: 'new', label: t('Not cooked yet'), test: (r) => r.cookedCount === 0 },
];

function filtersFor(collections: Collection[]): FilterDef[] {
  return [
    ...BASE_FILTERS,
    ...collections.map((c) => ({
      id: `c:${c.id}`,
      label: t('In {name}', { name: c.name }),
      test: (r: Recipe) => r.collectionIds.includes(c.id),
    })),
  ];
}

type Row = { recipe: Recipe; label: string; meta: string };

/** Search your own recipes by name, ingredient or creator, or by what's in the fridge. */
export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const safeTop = useTop();

  const recipes = useDbQuery(listRecipes, []);
  const collections = useDbQuery(listCollections, []);
  const [mode, setMode] = useState<Mode>('text');
  const [q, setQ] = useState('');
  const [have, setHave] = useState<string[]>([]);
  const [extra, setExtra] = useState<string[]>([]);
  const [on, setOn] = useState<string[]>([]);

  if (!recipes || !collections) return <View style={styles.screen} />;

  // Only filters that would leave something; one that no longer does is let go.
  const filters = filtersFor(collections).filter((f) => recipes.some(f.test));
  const active = filters.filter((f) => on.includes(f.id));
  const pool = recipes.filter((r) => active.every((f) => f.test(r)));
  const collectionName = (r: Recipe) => collections.find((c) => r.collectionIds.includes(c.id))?.name ?? t('Library');
  const byHave = mode === 'have';

  const rows: Row[] = byHave
    ? searchByIngredients(pool, have).map((h) => ({
        recipe: h.recipe,
        label: t('You have {have} of {total}', { have: h.have, total: h.total }),
        meta: h.missing.length ? t('Missing: {list}', { list: commas(h.missing) }) : t('You have everything'),
      }))
    : searchText(pool, collections, q).map((r) => ({
        recipe: r,
        label: `${collectionName(r)} · ${sourceLabel(r)}`,
        meta: [recipeMeta(r), r.cookedCount > 0 ? t('Cooked') : null].filter(Boolean).join(' · '),
      }));

  const suggestions = [...extra, ...commonIngredients(recipes).filter((w) => !extra.includes(w))];
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const addTyped = () => {
    const word = norm(q);
    if (!word) return;
    if (!extra.includes(word)) setExtra([word, ...extra]);
    if (!have.includes(word)) setHave([...have, word]);
    setQ('');
  };

  const narrowed = q.trim() !== '' || active.length > 0;
  const countLabel = byHave
    ? have.length === 0
      ? t('Tap what you have')
      : tn(rows.length, '{n} recipe', '{n} recipes')
    : narrowed
      ? tn(rows.length, '{n} recipe of {total}', '{n} recipes of {total}', { total: recipes.length })
      : tn(recipes.length, '{n} recipe', '{n} recipes');
  const nothing = rows.length === 0 && (byHave ? have.length > 0 : narrowed);

  return (
    <View style={styles.screen}>
      <Pages
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        top={safeTop + 8}
        bottom={insets.bottom + 40}
        gap={16}
        left={
          <>
            <View style={styles.top}>
              <View style={styles.field}>
                <Search size={17} />
                <TextInput
                  value={q}
                  onChangeText={setQ}
                  onSubmitEditing={byHave ? addTyped : undefined}
                  submitBehavior={byHave ? 'submit' : 'blurAndSubmit'}
                  placeholder={byHave ? t('Add another ingredient') : t('Title, ingredient, creator')}
                  placeholderTextColor={color.muted}
                  accessibilityLabel={byHave ? t('Add an ingredient you have') : t('Search your recipes')}
                  returnKeyType={byHave ? 'done' : 'search'}
                  autoFocus
                  autoCorrect={false}
                  autoCapitalize="none"
                  style={styles.input}
                />
                {q !== '' && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('Clear')}
                    hitSlop={10}
                    onPress={() => setQ('')}
                  >
                    <Close size={15} color={color.muted} />
                  </Pressable>
                )}
              </View>
              <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.back()}>
                <Line style={type.link}>{t('Cancel')}</Line>
              </Pressable>
            </View>

            <Segmented<Mode>
              label={t('Search by')}
              options={[
                ['text', t('Search')],
                ['have', t('Use what I have')],
              ]}
              value={mode}
              onChange={(m) => {
                setMode(m);
                setQ('');
              }}
            />

            {byHave && (
              <View style={{ gap: 8 }}>
                <Line style={type.small}>{t('What do you have? Tap to add')}</Line>
                <View style={styles.wrap}>
                  {suggestions.map((w) => (
                    <Pill
                      key={w}
                      label={w[0].toUpperCase() + w.slice(1)}
                      on={have.includes(w)}
                      onPress={() => setHave(toggle(have, w))}
                    />
                  ))}
                </View>
              </View>
            )}

            {filters.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={{ marginHorizontal: -space.gutter }}
                contentContainerStyle={{ paddingHorizontal: space.gutter, gap: 8 }}
              >
                {filters.map((f) => (
                  <Pill key={f.id} label={f.label} on={on.includes(f.id)} onPress={() => setOn(toggle(on, f.id))} />
                ))}
              </ScrollView>
            )}

            <Eyebrow>{countLabel}</Eyebrow>
          </>
        }
        right={
          <>
            {nothing && (
              <View style={styles.empty}>
                <Display fit size={22} style={{ textAlign: 'center' }}>
                  {t('Nothing in your library')}
                </Display>
                <Line style={[type.small, { textAlign: 'center', lineHeight: 19 }]}>
                  {active.length > 0
                    ? t('Try fewer filters, or look for it in Discover.')
                    : t('Look for it in Discover instead.')}
                </Line>
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    router.push({
                      pathname: '/discover/search',
                      params: { q: byHave ? have.join(' ') : q.trim() },
                    })
                  }
                  style={styles.emptyBtn}
                >
                  <Line style={styles.emptyBtnText}>{t('Search Discover')}</Line>
                </Pressable>
              </View>
            )}

            <Columns>
              {rows.map(({ recipe: r, label, meta }) => (
                <Pressable
                  key={r.id}
                  accessibilityRole="button"
                  onPress={() => router.push(`/recipe/${r.id}`)}
                  style={styles.row}
                >
                  <RecipeArt imageUri={r.imageUri} tone={r.tone} style={styles.thumb} />
                  <View style={{ flex: 1, gap: 3 }}>
                    <Line style={type.source}>{label}</Line>
                    <Text style={styles.title} numberOfLines={2}>
                      {r.title}
                    </Text>
                    {meta !== '' && (
                      <Text style={type.small} numberOfLines={2}>
                        {meta}
                      </Text>
                    )}
                  </View>
                  <ChevronRight size={16} color={color.borderStrong} />
                </Pressable>
              ))}
            </Columns>
          </>
        }
      />
      <TopFade />
    </View>
  );
}

function Pill({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[styles.pill, on && styles.pillOn]}
    >
      <Line style={[styles.pillText, on && { color: color.onTonal }]}>{label}</Line>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  field: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    backgroundColor: color.surface,
    borderWidth: 1.5,
    borderColor: color.ink,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
  },
  input: { flex: 1, fontFamily: font.body, fontSize: 15, color: color.ink, paddingVertical: 0 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: color.border,
    justifyContent: 'center',
  },
  pillOn: { backgroundColor: color.tonal, borderColor: color.tonal },
  pillText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  empty: {
    paddingVertical: 22,
    paddingHorizontal: 20,
    borderRadius: 24,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: color.borderStrong,
    alignItems: 'center',
    gap: 8,
  },
  emptyBtn: {
    height: 44,
    paddingHorizontal: 20,
    borderRadius: 22,
    backgroundColor: color.tonal,
    justifyContent: 'center',
    marginTop: 4,
  },
  emptyBtnText: { fontFamily: font.medium, fontSize: 14, color: color.onTonal },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  thumb: { width: 60, height: 60, borderRadius: 30, overflow: 'hidden' },
  title: { fontFamily: font.display, fontSize: 18, lineHeight: 21, color: color.ink },
});
