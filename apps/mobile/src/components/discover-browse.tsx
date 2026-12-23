import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  CATEGORY_LABEL,
  DISCOVER_SORTS,
  SORT_LABEL,
  norm,
  visibleCategories,
  type DiscoverCategory,
  type DiscoverHome,
  type DiscoverSort,
} from '@dinnershelf/shared';

import { DiscoverArt, Grid } from '@/components/discover-cards';
import { Glass } from '@/components/glass';
import { ChevronRight, Close, Search } from '@/components/icons';
import { usePageTop, PageBar, PagePill } from '@/components/page-bar';
import { TopFade } from '@/components/top-fade';
import { Display, Eyebrow, Italic, SecondaryButton, Segmented } from '@/components/ui';
import { commas, count, rich, t, tn } from '@/i18n';
import { fetchIngredients, fetchList, useRemote } from '@/lib/discover';
import { useKeyboardOverlap } from '@/lib/use-keyboard';
import { Columns, Pages } from '@/components/pages';
import { useScreen, useTop } from '@/lib/screen';
import { color, font, space, type } from '@/theme';
import { Line } from './line';

/**
 * Browse and search Discover: one category, one creator, or everything. As the search screen
 * (`searching`), the field sits at the bottom, above the keyboard, and results follow the typing.
 */
export function DiscoverBrowse({ searching = false }: { searching?: boolean }) {
  const params = useLocalSearchParams<{
    category?: DiscoverCategory;
    creator?: string;
    title?: string;
    /** Carried over from a Library search that found nothing. */
    q?: string;
  }>();
  const insets = useSafeAreaInsets();
  const safeTop = useTop();
  const pageTop = usePageTop();
  const { side, pages, page } = useScreen();
  const root = useRef<ComponentRef<typeof View>>(null);
  const keyboard = useKeyboardOverlap(root);
  const [category, setCategory] = useState<DiscoverCategory>(params.category ?? 'trending');
  const [sort, setSort] = useState<DiscoverSort>(params.category === 'quick' ? 'quickest' : 'views');
  const [text, setText] = useState(params.q ?? '');
  const [q, setQ] = useState(params.q ?? '');
  // "Use what I have", in the search screen: the typed field adds ingredients instead.
  const [mode, setMode] = useState<'text' | 'have'>('text');
  const [have, setHave] = useState<string[]>([]);
  const [extra, setExtra] = useState<string[]>([]);
  const byHave = searching && mode === 'have';
  useEffect(() => {
    if (!searching || byHave) return;
    const timer = setTimeout(() => setQ(text.trim()), 350);
    return () => clearTimeout(timer);
  }, [searching, byHave, text]);
  const haveKey = have.join(',');
  const list = useRemote(
    () => fetchList(byHave ? { category, have } : { category, sort, q, creator: params.creator }),
    [byHave, category, sort, q, haveKey, params.creator],
  );
  const offered = useRemote(() => (searching ? fetchIngredients() : Promise.resolve([])), [searching]);
  const suggestions = [...extra, ...(offered.data ?? []).filter((w) => !extra.includes(w))];
  const toggleHave = (w: string) => setHave(have.includes(w) ? have.filter((x) => x !== w) : [...have, w]);
  const addTyped = (typed: string) => {
    const word = norm(typed);
    if (!word) return;
    if (!extra.includes(word)) setExtra([word, ...extra]);
    if (!have.includes(word)) setHave([...have, word]);
    setText('');
  };

  const [counts, setCounts] = useState<DiscoverHome['categoryCounts']>();
  const latestCounts = list.data?.categoryCounts;
  // Keeps the last counts while the next page loads, so the pills don't blink.
  if (latestCounts && latestCounts !== counts) setCounts(latestCounts);
  const pills = visibleCategories(counts, category);

  const nextSort = DISCOVER_SORTS[(DISCOVER_SORTS.indexOf(sort) + 1) % DISCOVER_SORTS.length];
  const sortHint = t('Sorted by {sort}. Switch to {next}', {
    sort: t(SORT_LABEL[sort]),
    next: t(SORT_LABEL[nextSort]),
  });

  return (
    <View ref={root} style={styles.screen}>
      <Pages
        keyboardShouldPersistTaps="handled"
        top={searching ? safeTop + 8 : pageTop}
        bottom={searching ? keyboard + insets.bottom + 100 : insets.bottom + 40}
        gap={18}
        left={
          <>
            {searching ? null : (
              <>
                <View style={{ gap: 4 }}>
                  <Eyebrow>{list.data ? tn(list.data.total, '{n} recipe', '{n} recipes') : ' '}</Eyebrow>
                  <Display size={46}>
                    {params.title ? (
                      params.title
                    ) : category === 'trending' ? (
                      rich(t('Trending *now*'), (s) => <Italic>{s}</Italic>)
                    ) : (
                      <Italic>{t(CATEGORY_LABEL[category])}</Italic>
                    )}
                  </Display>
                </View>

                <View style={styles.search}>
                  <Search size={18} />
                  <TextInput
                    value={text}
                    onChangeText={setText}
                    onSubmitEditing={() => setQ(text.trim())}
                    onEndEditing={() => setQ(text.trim())}
                    placeholder={t('Search recipes, ingredients, creators')}
                    placeholderTextColor={color.muted}
                    accessibilityLabel={t('Search Discover')}
                    returnKeyType="search"
                    autoCorrect={false}
                    style={styles.searchInput}
                  />
                </View>
              </>
            )}

            {searching && (
              <Segmented<'text' | 'have'>
                label={t('Search by')}
                options={[
                  ['text', t('Search')],
                  ['have', t('Use what I have')],
                ]}
                value={mode}
                onChange={(m) => {
                  setMode(m);
                  setText(m === 'text' ? q : '');
                }}
              />
            )}

            {byHave && (
              <View style={{ gap: 8 }}>
                <Line style={type.small}>{t('What do you have? Tap to add')}</Line>
                <View style={styles.wrap}>
                  {suggestions.map((w) => {
                    const on = have.includes(w);
                    return (
                      <Pressable
                        key={w}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        onPress={() => toggleHave(w)}
                        style={[styles.chip, styles.haveChip, on && styles.chipOn]}
                      >
                        <Line style={[styles.chipText, on && { color: color.onTonal }]}>
                          {w.charAt(0).toUpperCase() + w.slice(1)}
                        </Line>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            {!params.creator && pills.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -space.gutter }}
                contentContainerStyle={{ paddingHorizontal: space.gutter, gap: 8 }}
              >
                {pills.map((c) => {
                  const on = c === category;
                  return (
                    <Pressable
                      key={c}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      onPress={() => setCategory(c)}
                      style={[styles.chip, on && styles.chipOn]}
                    >
                      <Line style={[styles.chipText, on && { color: color.onTonal }]}>
                        {c === 'trending' ? t('All') : t(CATEGORY_LABEL[c])}
                      </Line>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}

            {/* Beside the strip too: a button with words stays with the page, over the list it sorts. */}
            {(searching || !!side) && (
              <View style={styles.countRow}>
                <Eyebrow>
                  {/* Not searching, the number is over the title already. */}
                  {!searching
                    ? ' '
                    : byHave && have.length === 0
                      ? t('Tap what you have')
                      : list.data
                        ? tn(list.data.total, '{n} recipe', '{n} recipes')
                        : ' '}
                </Eyebrow>
                {!byHave && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={sortHint}
                    onPress={() => setSort(nextSort)}
                    style={styles.sort}
                  >
                    <Line style={styles.sortText}>{t(SORT_LABEL[sort])}</Line>
                  </Pressable>
                )}
              </View>
            )}
          </>
        }
        right={
          <>
            {list.error && !list.data && (
              <View style={{ gap: 10 }}>
                <Text style={type.body}>{list.error}</Text>
                <SecondaryButton label={t('Try again')} onPress={list.reload} />
              </View>
            )}
            {list.data && list.data.items.length === 0 && !(byHave && have.length === 0) && (
              <Line style={[type.body, { color: color.muted }]}>
                {byHave
                  ? t('Nothing in Discover uses those yet.')
                  : q
                    ? t('Nothing here yet for “{q}”.', { q })
                    : t('Nothing here yet.')}
              </Line>
            )}
            {byHave && have.length > 0 && list.data && (
              <Columns>
                {list.data.items.map((c) => (
                  <Pressable
                    key={c.id}
                    accessibilityRole="button"
                    onPress={() => router.push(`/discover/${c.id}`)}
                    style={styles.row}
                  >
                    <DiscoverArt card={c} style={styles.thumb} />
                    <View style={{ flex: 1, gap: 3 }}>
                      <Line style={type.source}>
                        {c.match
                          ? t('You have {n} of {total}', { n: c.match.have, total: c.match.total })
                          : (c.creator ?? '')}
                      </Line>
                      <Text style={styles.rowTitle} numberOfLines={2}>
                        {c.title}
                      </Text>
                      <Text style={type.small} numberOfLines={2}>
                        {c.match?.missing.length
                          ? t('Missing: {list}', { list: commas(c.match.missing) })
                          : t('You have everything')}
                      </Text>
                    </View>
                    <ChevronRight size={16} color={color.borderStrong} />
                  </Pressable>
                ))}
              </Columns>
            )}
            {!byHave && list.data && (
              <Grid
                cards={list.data.items}
                badge={(c) =>
                  sort === 'quickest' && c.totalMinutes
                    ? t('{n} min', { n: c.totalMinutes })
                    : c.viewCount
                      ? count(c.viewCount)
                      : null
                }
              />
            )}
          </>
        }
      />
      {searching ? (
        <TopFade />
      ) : (
        <PageBar
          label={t('Back to Discover')}
          right={!side && <PagePill label={t(SORT_LABEL[sort])} a11y={sortHint} onPress={() => setSort(nextSort)} />}
        />
      )}
      {searching && (
        // Where the field was on Discover: at the bottom, riding on the keyboard.
        <View
          style={[
            styles.dock,
            { bottom: keyboard ? keyboard + 8 : Math.max(insets.bottom - 6, 12) },
            pages && { left: page + 16 },
          ]}
        >
          <Glass style={styles.field}>
            <Search size={18} />
            <TextInput
              value={text}
              onChangeText={setText}
              onSubmitEditing={(e) => (byHave ? addTyped(e.nativeEvent.text) : setQ(e.nativeEvent.text.trim()))}
              onEndEditing={byHave ? undefined : (e) => setQ(e.nativeEvent.text.trim())}
              submitBehavior={byHave ? 'submit' : 'blurAndSubmit'}
              placeholder={byHave ? t('Add another ingredient') : t('Recipes, ingredients, creators')}
              placeholderTextColor={color.muted}
              accessibilityLabel={byHave ? t('Add an ingredient you have') : t('Search Discover')}
              returnKeyType={byHave ? 'done' : 'search'}
              autoCapitalize="none"
              autoFocus
              autoCorrect={false}
              style={styles.searchInput}
            />
          </Glass>
          <Glass style={styles.close}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Close search')}
              onPress={() => router.back()}
              style={styles.closeBtn}
            >
              <Close size={16} />
            </Pressable>
          </Glass>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  dock: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', gap: 8 },
  field: {
    flex: 1,
    height: 52,
    borderRadius: 26,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
  },
  close: { width: 52, height: 52, borderRadius: 26 },
  closeBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  haveChip: { height: 40, paddingHorizontal: 16, borderRadius: 20 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  thumb: { width: 60, height: 60, borderRadius: 30 },
  rowTitle: { fontFamily: font.display, fontSize: 18, lineHeight: 21, color: color.ink },
  countRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  search: {
    height: 52,
    borderRadius: 26,
    backgroundColor: color.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
  },
  searchInput: { flex: 1, fontFamily: font.body, fontSize: 15, color: color.ink },
  chip: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: color.border,
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: color.tonal, borderColor: color.tonal },
  chipText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  sort: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: color.border,
    justifyContent: 'center',
  },
  sortText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
});
