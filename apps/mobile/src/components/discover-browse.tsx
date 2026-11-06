import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  CATEGORY_LABEL,
  DISCOVER_SORTS,
  SORT_LABEL,
  formatCount,
  visibleCategories,
  type DiscoverCategory,
  type DiscoverHome,
  type DiscoverSort,
} from '@ladle/shared';

import { Grid } from '@/components/discover-cards';
import { ChevronLeft, Search } from '@/components/icons';
import { CircleButton, Display, Eyebrow, Italic, SecondaryButton } from '@/components/ui';
import { fetchList, useRemote } from '@/lib/discover';
import { plural } from '@/lib/format';
import { color, font, space, type } from '@/theme';

/**
 * Browse and search Discover: one category, one creator, or everything. As the search screen
 * (`searching`), the field sits on top with Cancel, and results follow the typing.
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
  const [category, setCategory] = useState<DiscoverCategory>(params.category ?? 'trending');
  const [sort, setSort] = useState<DiscoverSort>(params.category === 'quick' ? 'quickest' : 'views');
  const [text, setText] = useState(params.q ?? '');
  const [q, setQ] = useState(params.q ?? '');
  useEffect(() => {
    if (!searching) return;
    const t = setTimeout(() => setQ(text.trim()), 350);
    return () => clearTimeout(t);
  }, [searching, text]);
  const list = useRemote(
    () => fetchList({ category, sort, q, creator: params.creator }),
    [category, sort, q, params.creator],
  );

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
    <View style={styles.screen}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: insets.top + 8,
          paddingBottom: insets.bottom + 40,
          paddingHorizontal: space.gutter,
          gap: 18,
        }}
      >
        {searching ? (
          <>
            <View style={styles.top}>
              <View style={[styles.search, styles.searchActive]}>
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
                  autoFocus
                  autoCorrect={false}
                  style={styles.searchInput}
                />
              </View>
              <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.back()}>
                <Text style={type.link}>Cancel</Text>
              </Pressable>
            </View>
          </>
        ) : (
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
                  <Text style={[styles.chipText, on && { color: color.onInk }]}>
                    {c === 'trending' ? 'All' : CATEGORY_LABEL[c]}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        {searching && (
          <View style={styles.countRow}>
            <Eyebrow>{list.data ? plural(list.data.total, 'recipe') : ' '}</Eyebrow>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Sorted by ${SORT_LABEL[sort]}. Switch to ${SORT_LABEL[nextSort]}`}
              onPress={() => setSort(nextSort)}
              style={styles.sort}
            >
              <Text style={styles.sortText}>{SORT_LABEL[sort]}</Text>
            </Pressable>
          </View>
        )}

        {list.error && !list.data && (
          <View style={{ gap: 10 }}>
            <Text style={type.body}>{list.error}</Text>
            <SecondaryButton label="Try again" onPress={list.reload} />
          </View>
        )}
        {list.data && list.data.items.length === 0 && (
          <Text style={[type.body, { color: color.muted }]}>Nothing here yet{q ? ` for “${q}”` : ''}.</Text>
        )}
        {list.data && (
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
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  header: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  searchActive: { flex: 1, height: 48, borderWidth: 1.5, borderColor: color.ink, paddingHorizontal: 14 },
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
  chipOn: { backgroundColor: color.ink, borderColor: color.ink },
  chipText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
});
