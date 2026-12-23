import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  CATEGORY_LABEL,
  DISCOVER_SORTS,
  SORT_LABEL,
  formatCount,
  norm,
  visibleCategories,
  type DiscoverCategory,
  type DiscoverHome,
  type DiscoverSort,
} from '@dinnershelf/shared';

import { DiscoverArt, Grid } from '@/components/discover-cards';
import { Glass } from '@/components/glass';
import { ChevronLeft, ChevronRight, Close, Search } from '@/components/icons';
import { CircleButton, Display, Eyebrow, Italic, SecondaryButton, Segmented } from '@/components/ui';
import { fetchIngredients, fetchList, useRemote } from '@/lib/discover';
import { plural } from '@/lib/format';
import { useKeyboardOverlap } from '@/lib/use-keyboard';
import { color, font, space, type } from '@/theme';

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
    const t = setTimeout(() => setQ(text.trim()), 350);
    return () => clearTimeout(t);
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

  const [head, tail] = params.title
    ? [params.title, '']
    : category === 'trending'
      ? ['Trending', 'now']
      : ['', CATEGORY_LABEL[category]];
  const nextSort = DISCOVER_SORTS[(DISCOVER_SORTS.indexOf(sort) + 1) % DISCOVER_SORTS.length];

  return (
    <View ref={root} style={styles.screen}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: insets.top + 8,
          paddingBottom: searching ? keyboard + insets.bottom + 100 : insets.bottom + 40,
          paddingHorizontal: space.gutter,
          gap: 18,
        }}
      >
        {searching ? null : (
          <>
            <View style={styles.header}>
              <CircleButton onPress={() => router.back()} accessibilityLabel="Back to Discover">
                <ChevronLeft />
              </CircleButton>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Sorted by ${SORT_LABEL[sort]}. Switch to ${SORT_LABEL[nextSort]}`}
                onPress={() => setSort(nextSort)}
                style={styles.sort}
              >
                <Text style={styles.sortText}>{SORT_LABEL[sort]}</Text>
              </Pressable>
            </View>

            <View style={{ gap: 4 }}>
              <Eyebrow>{list.data ? plural(list.data.total, 'recipe') : ' '}</Eyebrow>
              <Display size={46}>
                {head ? `${head} ` : ''}
                <Italic>{tail}</Italic>
              </Display>
            </View>

            <View style={styles.search}>
              <Search size={18} />
              <TextInput
                value={text}
                onChangeText={setText}
                onSubmitEditing={() => setQ(text.trim())}
                onEndEditing={() => setQ(text.trim())}
                placeholder="Search recipes, ingredients, creators"
                placeholderTextColor={color.muted}
                accessibilityLabel="Search Discover"
                returnKeyType="search"
                autoCorrect={false}
                style={styles.searchInput}
              />
            </View>
          </>
        )}

        {searching && (
          <Segmented<'text' | 'have'>
            label="Search by"
            options={[
              ['text', 'Search'],
              ['have', 'Use what I have'],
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
            <Text style={type.small}>What do you have? Tap to add</Text>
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
                    <Text style={[styles.chipText, on && { color: color.onTonal }]}>
                      {w.charAt(0).toUpperCase() + w.slice(1)}
                    </Text>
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
                  <Text style={[styles.chipText, on && { color: color.onTonal }]}>
                    {c === 'trending' ? 'All' : CATEGORY_LABEL[c]}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        {searching && (
          <View style={styles.countRow}>
            <Eyebrow>
              {byHave && have.length === 0 ? 'Tap what you have' : list.data ? plural(list.data.total, 'recipe') : ' '}
            </Eyebrow>
            {!byHave && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Sorted by ${SORT_LABEL[sort]}. Switch to ${SORT_LABEL[nextSort]}`}
                onPress={() => setSort(nextSort)}
                style={styles.sort}
              >
                <Text style={styles.sortText}>{SORT_LABEL[sort]}</Text>
              </Pressable>
            )}
          </View>
        )}

        {list.error && !list.data && (
          <View style={{ gap: 10 }}>
            <Text style={type.body}>{list.error}</Text>
            <SecondaryButton label="Try again" onPress={list.reload} />
          </View>
        )}
        {list.data && list.data.items.length === 0 && !(byHave && have.length === 0) && (
          <Text style={[type.body, { color: color.muted }]}>
            {byHave ? 'Nothing in Discover uses those yet.' : `Nothing here yet${q ? ` for “${q}”` : ''}.`}
          </Text>
        )}
        {byHave && have.length > 0 && list.data && (
          <View>
            {list.data.items.map((c) => (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                onPress={() => router.push(`/discover/${c.id}`)}
                style={styles.row}
              >
                <DiscoverArt card={c} style={styles.thumb} />
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={type.source} numberOfLines={1}>
                    {c.match ? `You have ${c.match.have} of ${c.match.total}` : (c.creator ?? '')}
                  </Text>
                  <Text style={styles.rowTitle} numberOfLines={2}>
                    {c.title}
                  </Text>
                  <Text style={type.small} numberOfLines={2}>
                    {c.match?.missing.length ? `Missing: ${c.match.missing.join(', ')}` : 'You have everything'}
                  </Text>
                </View>
                <ChevronRight size={16} color={color.borderStrong} />
              </Pressable>
            ))}
          </View>
        )}
        {!byHave && list.data && (
          <Grid
            cards={list.data.items}
            badge={(c) =>
              sort === 'quickest' && c.totalMinutes
                ? `${c.totalMinutes} min`
                : c.viewCount
                  ? formatCount(c.viewCount)
                  : null
            }
          />
        )}
      </ScrollView>
      {searching && (
        // Where the field was on Discover: at the bottom, riding on the keyboard.
        <View style={[styles.dock, { bottom: keyboard ? keyboard + 8 : Math.max(insets.bottom - 6, 12) }]}>
          <Glass style={styles.field}>
            <Search size={18} />
            <TextInput
              value={text}
              onChangeText={setText}
              onSubmitEditing={(e) => (byHave ? addTyped(e.nativeEvent.text) : setQ(e.nativeEvent.text.trim()))}
              onEndEditing={byHave ? undefined : (e) => setQ(e.nativeEvent.text.trim())}
              submitBehavior={byHave ? 'submit' : 'blurAndSubmit'}
              placeholder={byHave ? 'Add another ingredient' : 'Recipes, ingredients, creators'}
              placeholderTextColor={color.muted}
              accessibilityLabel={byHave ? 'Add an ingredient you have' : 'Search Discover'}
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
              accessibilityLabel="Close search"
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
  header: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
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
  sort: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: color.border,
    justifyContent: 'center',
  },
  sortText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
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
});
