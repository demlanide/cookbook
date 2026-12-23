import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  SOURCE_LABEL,
  conflictSummary,
  convertTemperatures,
  findConflicts,
  formatClock,
  formatCount,
  ingredientAmount,
  type DiscoverRecipe,
} from '@dinnershelf/shared';

import { CreatorAvatar } from '@/components/creator-avatar';
import { DietWarning } from '@/components/diet-warning';
import { ArchCard, DiscoverArt, Pill } from '@/components/discover-cards';
import { useDiscoverSave } from '@/components/discover-save';
import { Bookmark, Play } from '@/components/icons';
import { EdgeGlass, GlassButton } from '@/components/glass';
import { PAGE_BAR, PageBar, PagePill } from '@/components/page-bar';
import { ReportSheet } from '@/components/report-sheet';
import { SystemButton } from '@/components/system-button';
import { Display, Italic, SecondaryButton } from '@/components/ui';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { fetchRecipe, saveFromDiscover, useRemote } from '@/lib/discover';
import { plural, splitTitle } from '@/lib/format';
import { useCompact } from '@/lib/screen';
import { color, font, space, type } from '@/theme';

type Tab = 'ing' | 'steps' | 'nut';

export default function DiscoverRecipeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const remote = useRemote(() => fetchRecipe(id), [id]);
  const r = remote.data;

  if (!r) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + PAGE_BAR, paddingHorizontal: space.gutter, gap: 20 }]}>
        <PageBar label="Back to Discover" />
        {remote.error && (
          <>
            <Text style={type.body}>{remote.error}</Text>
            <SecondaryButton label="Try again" onPress={remote.reload} />
          </>
        )}
      </View>
    );
  }
  return <RecipeView r={r} />;
}

function RecipeView({ r }: { r: DiscoverRecipe }) {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const compact = useCompact();
  const settings = useDbQuery(getSettings, []);
  const { save, savedId, sheet } = useDiscoverSave();
  const [tab, setTab] = useState<Tab>('ing');
  const [reporting, setReporting] = useState(false);
  const [pastPhoto, setPastPhoto] = useState(false);
  const underButtons = Math.max(insets.bottom - 6, 12);
  const local = savedId(r);
  const [head, tail] = splitTitle(r.title);
  const platform = SOURCE_LABEL[r.platform];
  const isVideo = ['tiktok', 'instagram', 'youtube'].includes(r.platform);
  const warning = settings ? conflictSummary(findConflicts(r.ingredients, settings)) : null;
  const posted = r.postedAt
    ? new Date(r.postedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : null;
  // Straight to the system: iOS hands TikTok, Instagram and YouTube links to their apps, else Safari.
  const open = (url: string) => Linking.openURL(url).catch(() => undefined);

  const addToMeals = async () => {
    const recipeId = local ?? (await saveFromDiscover(db, r, []));
    router.push({ pathname: '/meals/add', params: { recipeId } });
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        onScroll={(e) => setPastPhoto(e.nativeEvent.contentOffset.y > (compact ? 220 : 300) - insets.top - 80)}
        scrollEventThrottle={32}
        contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
      >
        <DiscoverArt card={r} style={[styles.hero, compact && { height: 220 }]}>
          {r.viewCount ? (
            <View style={{ position: 'absolute', left: 8, bottom: 36 }}>
              <Pill>{formatCount(r.viewCount)} views</Pill>
            </View>
          ) : null}
        </DiscoverArt>

        <View style={styles.card}>
          <View style={{ gap: 8 }}>
            <Display size={32}>
              {head}
              <Italic>{tail}</Italic>
            </Display>
            {r.creator && (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  router.push({
                    pathname: '/discover/list',
                    params: { creator: `${r.platform}:${r.creator!.toLowerCase()}`, title: r.creator! },
                  })
                }
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
              >
                <CreatorAvatar platform={r.platform} handle={r.creator} size={32} />
                <View style={{ flex: 1 }}>
                  <Text style={[type.bodyMedium, { fontSize: 14 }]}>
                    {r.creator}
                    {r.verified ? ' ✓' : ''}
                  </Text>
                  <Text style={type.small}>
                    {platform} · {plural(r.creatorRecipeCount, 'recipe')} in Discover
                  </Text>
                </View>
              </Pressable>
            )}
          </View>

          <View style={styles.stats}>
            <Stat value={r.totalMinutes ? String(r.totalMinutes) : '–'} label="min" />
            <Stat value={String(r.servings)} label="servings" />
            <Stat value={r.kcal !== null ? String(r.kcal) : '–'} label="kcal" />
            <Stat value={r.protein !== null ? `${r.protein} g` : '–'} label="protein" last />
          </View>

          {warning && <DietWarning title={warning.title} detail={warning.detail} />}

          <View accessibilityRole="tablist" style={styles.tabs}>
            {(
              [
                ['ing', 'Ingredients'],
                ['steps', 'Method'],
                ['nut', 'Nutrition'],
              ] as [Tab, string][]
            ).map(([key, label]) => (
              <Pressable
                key={key}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === key }}
                onPress={() => setTab(key)}
                style={[styles.tab, tab === key && { backgroundColor: color.tonal }]}
              >
                <Text style={[styles.tabLabel, tab === key && { color: color.onTonal }]}>{label}</Text>
              </Pressable>
            ))}
          </View>

          <View>
            {tab === 'ing' &&
              r.ingredients.map((ing, i) => (
                <Row
                  key={`${ing.name}-${i}`}
                  a={ing.name}
                  b={ingredientAmount(ing, r.servings, r.servings, settings?.units ?? undefined)}
                />
              ))}
            {tab === 'steps' &&
              r.steps.map((s, i) => (
                <Row
                  key={i}
                  a={`${i + 1}. ${settings?.units ? convertTemperatures(s.text, settings.units) : s.text}`}
                  b={s.timerSeconds ? formatClock(s.timerSeconds) : ''}
                />
              ))}
            {tab === 'nut' &&
              (r.nutrition ? (
                <>
                  <Row a="Calories" b={`${Math.round(r.nutrition.kcal)} kcal`} />
                  <Row a="Protein" b={`${Math.round(r.nutrition.protein)} g`} />
                  <Row a="Carbohydrates" b={`${Math.round(r.nutrition.carbs)} g`} />
                  <Row a="Fat" b={`${Math.round(r.nutrition.fat)} g`} />
                  {r.nutrition.fiber !== null && <Row a="Fiber" b={`${Math.round(r.nutrition.fiber)} g`} />}
                  {r.nutrition.sodium !== null && <Row a="Sodium" b={`${Math.round(r.nutrition.sodium)} mg`} />}
                </>
              ) : (
                <Text style={type.small}>No nutrition for this recipe yet.</Text>
              ))}
          </View>

          <View accessibilityLabel="Credit" style={styles.credit}>
            <Text style={type.source}>Credit</Text>
            <Text style={[type.body, { fontSize: 14, lineHeight: 20 }]}>
              Recipe by <Text style={{ fontFamily: font.semibold }}>{r.creator ?? new URL(r.sourceUrl).hostname}</Text>
              {isVideo
                ? `, from their ${platform} post${posted ? ` of ${posted}` : ''}`
                : `, from ${platform.toLowerCase()}`}
              .{r.nutrition ? ' Nutrition estimated by Dinner Shelf.' : ''}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 6, paddingTop: 2 }}>
              <Pressable accessibilityRole="link" hitSlop={6} onPress={() => open(r.creditUrl)}>
                <Text style={[type.link, { lineHeight: 24 }]}>
                  {r.creditUrl === r.sourceUrl ? 'See the original post' : `Visit ${r.creator ?? 'the creator'}`}
                </Text>
              </Pressable>
              {r.recipeUrl ? (
                <Pressable accessibilityRole="link" hitSlop={6} onPress={() => open(r.recipeUrl!)}>
                  <Text style={[type.link, { lineHeight: 24 }]}>
                    Full recipe on {new URL(r.recipeUrl).hostname.replace(/^www\./, '')}
                  </Text>
                </Pressable>
              ) : null}
              <Pressable accessibilityRole="link" hitSlop={6} onPress={() => router.push(`/discover/claim/${r.id}`)}>
                <Text style={[type.link, { lineHeight: 24, color: color.muted }]}>Is this your recipe?</Text>
              </Pressable>
              <Pressable accessibilityRole="button" hitSlop={6} onPress={() => setReporting(true)}>
                <Text style={[type.link, { lineHeight: 24, color: color.muted }]}>Report</Text>
              </Pressable>
            </View>
          </View>

          {r.moreFromCreator.length > 0 && (
            <View style={{ gap: 10 }}>
              <Display size={22}>
                More from <Italic>{r.creator}</Italic>
              </Display>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -space.gutter }}
                contentContainerStyle={{ paddingHorizontal: space.gutter, gap: 10 }}
              >
                {r.moreFromCreator.map((c) => (
                  <ArchCard key={c.id} card={c} />
                ))}
              </ScrollView>
            </View>
          )}
        </View>
      </ScrollView>

      <PageBar
        label="Back to Discover"
        fade={pastPhoto}
        right={
          <>
            <PagePill
              role="link"
              label="Original"
              a11y={`Original ${isVideo ? 'video' : 'recipe'} on ${platform}`}
              icon={<Play size={11} />}
              onPress={() => open(r.sourceUrl)}
            />
            <SystemButton
              kind="share"
              label="Share recipe"
              onPress={() =>
                Share.share({ message: `${r.title}${r.creator ? ` by ${r.creator}` : ''}: ${r.sourceUrl}` })
              }
            />
          </>
        }
      />
      <View style={[styles.bottomBar, { paddingBottom: underButtons }]}>
        <EdgeGlass style={[styles.bottomGlass, { height: underButtons + 28 }]} />
        <GlassButton label="Add to Meals" onPress={addToMeals} style={{ flex: 1 }} />
        <GlassButton
          main
          label={local ? 'Saved · Open' : 'Save to collection'}
          icon={<Bookmark size={14} filled={!!local} color={color.onInk} />}
          // Saved: swap this Discover page for the library copy instead of stacking the same recipe on top.
          onPress={() => (local ? router.replace(`/recipe/${local}`) : save(r))}
          style={{ flex: 1.3 }}
        />
      </View>
      {sheet}
      <ReportSheet
        visible={reporting}
        onClose={() => setReporting(false)}
        recipe={r}
        // Their recipes are hidden now, this one included.
        onHidCreator={() => router.back()}
      />
    </View>
  );
}

function Stat({ value, label, last }: { value: string; label: string; last?: boolean }) {
  return (
    <View style={[styles.stat, !last && { borderRightWidth: 1, borderRightColor: color.border }]}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={[type.small, { fontSize: 11 }]}>{label}</Text>
    </View>
  );
}

function Row({ a, b }: { a: string; b: string }) {
  return (
    <View style={styles.row}>
      <Text style={[type.body, { flex: 1, lineHeight: 21 }]}>{a}</Text>
      {b ? <Text style={[type.body, { color: color.muted }]}>{b}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  hero: { height: 300 },
  card: {
    marginTop: -28,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: color.bg,
    paddingTop: 22,
    paddingHorizontal: space.gutter,
    gap: 14,
  },
  stats: { flexDirection: 'row', paddingVertical: 12, borderRadius: 18, backgroundColor: color.surface },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: { fontFamily: font.semibold, fontSize: 16, color: color.ink },
  tabs: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 24, borderWidth: 1, borderColor: color.borderSoft },
  tab: { flex: 1, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  tabLabel: { fontFamily: font.medium, fontSize: 14, color: color.muted },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  credit: { paddingVertical: 14, paddingHorizontal: 16, borderRadius: 20, backgroundColor: color.surface, gap: 6 },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 14,
    paddingHorizontal: space.gutter,
    flexDirection: 'row',
    gap: 10,
  },
  bottomGlass: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
