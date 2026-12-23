import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  SOURCE_LABEL,
  convertTemperatures,
  findConflicts,
  formatClock,
  type DiscoverRecipe,
} from '@dinnershelf/shared';

import { conflictSummary } from '@/lib/diet-copy';
import { CreatorAvatar } from '@/components/creator-avatar';
import { DietWarning } from '@/components/diet-warning';
import { ArchCard, DiscoverArt, Pill } from '@/components/discover-cards';
import { useDiscoverSave } from '@/components/discover-save';
import { Bookmark, Play } from '@/components/icons';
import { EdgeGlass, GlassButton } from '@/components/glass';
import { usePageTop, PageBar, PagePill } from '@/components/page-bar';
import { ReportSheet } from '@/components/report-sheet';
import { SystemButton } from '@/components/system-button';
import { Display, Italic, SecondaryButton } from '@/components/ui';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { date, rich, t, tn } from '@/i18n';
import { fetchRecipe, saveFromDiscover, useRemote } from '@/lib/discover';
import { ingredientAmount, splitTitle, views } from '@/lib/format';
import { useCompact, useScreen, useTop } from '@/lib/screen';
import { color, font, space, type } from '@/theme';
import { Line } from '@/components/line';

type Tab = 'ing' | 'steps' | 'nut';

export default function DiscoverRecipeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const pageTop = usePageTop();
  const remote = useRemote(() => fetchRecipe(id), [id]);
  const r = remote.data;

  if (!r) {
    return (
      <View style={[styles.screen, { paddingTop: pageTop, paddingHorizontal: space.gutter, gap: 20 }]}>
        <PageBar label={t('Back to Discover')} />
        {remote.error && (
          <>
            <Text style={type.body}>{remote.error}</Text>
            <SecondaryButton label={t('Try again')} onPress={remote.reload} />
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
  const safeTop = useTop();
  const { pages, page, broad } = useScreen();
  const settings = useDbQuery(getSettings, []);
  const { save, savedId, sheet } = useDiscoverSave();
  const [tab, setTab] = useState<Tab>('ing');
  const [reporting, setReporting] = useState(false);
  const [pastPhoto, setPastPhoto] = useState(false);
  const underButtons = Math.max(insets.bottom - 6, 12);
  const local = savedId(r);
  const [head, tail] = splitTitle(r.title);
  const platform = t(SOURCE_LABEL[r.platform]);
  const isVideo = ['tiktok', 'instagram', 'youtube'].includes(r.platform);
  const warning = settings ? conflictSummary(findConflicts(r.ingredients, settings)) : null;
  const posted = r.postedAt ? date(r.postedAt, { month: 'short', day: 'numeric' }) : null;
  const name = r.creator ?? new URL(r.sourceUrl).hostname;
  const credit = isVideo
    ? posted
      ? t('Recipe by *{name}*, from their {platform} post of {date}.', { name, platform, date: posted })
      : t('Recipe by *{name}*, from their {platform} post.', { name, platform })
    : r.platform === 'pinterest'
      ? t('Recipe by *{name}*, from pinterest.', { name })
      : t('Recipe by *{name}*, from website.', { name });
  // Straight to the system: iOS hands TikTok, Instagram and YouTube links to their apps, else Safari.
  const open = (url: string) => Linking.openURL(url).catch(() => undefined);

  const addToMeals = async () => {
    const recipeId = local ?? (await saveFromDiscover(db, r, []));
    router.push({ pathname: '/meals/add', params: { recipeId } });
  };

  const photoHeight = broad ? 380 : compact ? 220 : 300;
  const photo = (
    <DiscoverArt card={r} style={[styles.hero, { height: photoHeight }]}>
      {r.viewCount ? (
        <View style={{ position: 'absolute', left: 8, bottom: 36 }}>
          <Pill>{views(r.viewCount)}</Pill>
        </View>
      ) : null}
    </DiscoverArt>
  );
  const summary = (
    <>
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
                {platform} · {tn(r.creatorRecipeCount, '{n} recipe in Discover', '{n} recipes in Discover')}
              </Text>
            </View>
          </Pressable>
        )}
      </View>

      <View style={styles.stats}>
        <Stat value={r.totalMinutes ? String(r.totalMinutes) : '–'} label={t('min')} />
        <Stat value={String(r.servings)} label={tn(r.servings, 'servings', 'servings')} />
        <Stat value={r.kcal !== null ? String(r.kcal) : '–'} label={t('kcal')} />
        <Stat value={r.protein !== null ? t('{n} g', { n: r.protein }) : '–'} label={t('protein')} last />
      </View>

      {warning && <DietWarning title={warning.title} detail={warning.detail} />}
    </>
  );
  const ingredients = r.ingredients.map((ing, i) => (
    <Row
      key={`${ing.name}-${i}`}
      a={ing.name}
      b={ingredientAmount(ing, r.servings, r.servings, settings?.units ?? undefined)}
    />
  ));
  const steps = r.steps.map((s, i) => (
    <Row
      key={i}
      a={`${i + 1}. ${settings?.units ? convertTemperatures(s.text, settings.units) : s.text}`}
      b={s.timerSeconds ? formatClock(s.timerSeconds) : ''}
    />
  ));
  const nutrients = r.nutrition ? (
    <>
      <Row a={t('Calories')} b={t('{n} kcal', { n: Math.round(r.nutrition.kcal) })} />
      <Row a={t('Protein')} b={t('{n} g', { n: Math.round(r.nutrition.protein) })} />
      <Row a={t('Carbohydrates')} b={t('{n} g', { n: Math.round(r.nutrition.carbs) })} />
      <Row a={t('Fat')} b={t('{n} g', { n: Math.round(r.nutrition.fat) })} />
      {r.nutrition.fiber !== null && <Row a={t('Fiber')} b={t('{n} g', { n: Math.round(r.nutrition.fiber) })} />}
      {r.nutrition.sodium !== null && <Row a={t('Sodium')} b={t('{n} mg', { n: Math.round(r.nutrition.sodium) })} />}
    </>
  ) : (
    <Line style={type.small}>{t('No nutrition for this recipe yet.')}</Line>
  );
  const rest = (
    <>
      <View accessibilityLabel={t('Credit')} style={styles.credit}>
        <Line style={type.source}>{t('Credit')}</Line>
        <Text style={[type.body, { fontSize: 14, lineHeight: 20 }]}>
          {rich(credit, (s) => (
            <Text style={{ fontFamily: font.semibold }}>{s}</Text>
          ))}
          {r.nutrition ? ` ${t('Nutrition estimated by Dinner Shelf.')}` : ''}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 6, paddingTop: 2 }}>
          <Pressable accessibilityRole="link" hitSlop={6} onPress={() => open(r.creditUrl)}>
            <Line style={[type.link, { lineHeight: 24 }]}>
              {r.creditUrl === r.sourceUrl
                ? t('See the original post')
                : r.creator
                  ? t('Visit {name}', { name: r.creator })
                  : t('Visit the creator')}
            </Line>
          </Pressable>
          {r.recipeUrl ? (
            <Pressable accessibilityRole="link" hitSlop={6} onPress={() => open(r.recipeUrl!)}>
              <Line style={[type.link, { lineHeight: 24 }]}>
                {t('Full recipe on {site}', { site: new URL(r.recipeUrl).hostname.replace(/^www\./, '') })}
              </Line>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="link" hitSlop={6} onPress={() => router.push(`/discover/claim/${r.id}`)}>
            <Line style={[type.link, { lineHeight: 24, color: color.muted }]}>{t('Is this your recipe?')}</Line>
          </Pressable>
          <Pressable accessibilityRole="button" hitSlop={6} onPress={() => setReporting(true)}>
            <Line style={[type.link, { lineHeight: 24, color: color.muted }]}>{t('Report')}</Line>
          </Pressable>
        </View>
      </View>

      {r.moreFromCreator.length > 0 && (
        <View style={{ gap: 10 }}>
          <Display fit size={22}>
            {rich(t('More from *{name}*', { name: r.creator ?? '' }), (s) => (
              <Italic>{s}</Italic>
            ))}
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
    </>
  );
  // With room for everything at once there are no tabs, so each part says what it is.
  const part = (title: string, rows: ReactNode) => (
    <View style={{ gap: 6 }}>
      <Display fit size={26}>
        {title}
      </Display>
      <View>{rows}</View>
    </View>
  );

  return (
    <View style={styles.screen}>
      {pages ? (
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <ScrollView
            style={{ flexGrow: 0, flexShrink: 0, width: page }}
            contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          >
            {photo}
            <View style={styles.card}>
              {summary}
              <View>{ingredients}</View>
            </View>
          </ScrollView>
          <ScrollView
            contentContainerStyle={[styles.second, { paddingTop: safeTop + 12, paddingBottom: insets.bottom + 120 }]}
          >
            {part(t('Method'), steps)}
            {part(t('Nutrition'), nutrients)}
            {rest}
          </ScrollView>
        </View>
      ) : (
        <ScrollView
          onScroll={(e) => setPastPhoto(e.nativeEvent.contentOffset.y > photoHeight - insets.top - 80)}
          scrollEventThrottle={32}
          contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
        >
          {photo}
          <View style={styles.card}>
            {summary}
            {broad ? (
              <>
                <View style={{ flexDirection: 'row', gap: 28, paddingTop: 6 }}>
                  <View style={{ flex: 1 }}>{part(t('Ingredients'), ingredients)}</View>
                  <View style={{ flex: 1 }}>{part(t('Method'), steps)}</View>
                </View>
                {part(t('Nutrition'), nutrients)}
              </>
            ) : (
              <>
                <View accessibilityRole="tablist" style={styles.tabs}>
                  {(
                    [
                      ['ing', t('Ingredients')],
                      ['steps', t('Method')],
                      ['nut', t('Nutrition')],
                    ] as [Tab, string][]
                  ).map(([key, label]) => (
                    <Pressable
                      key={key}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: tab === key }}
                      onPress={() => setTab(key)}
                      style={[styles.tab, tab === key && { backgroundColor: color.tonal }]}
                    >
                      <Line style={[styles.tabLabel, tab === key && { color: color.onTonal }]}>{label}</Line>
                    </Pressable>
                  ))}
                </View>

                <View>{tab === 'ing' ? ingredients : tab === 'steps' ? steps : nutrients}</View>
              </>
            )}
            {rest}
          </View>
        </ScrollView>
      )}

      <PageBar
        label={t('Back to Discover')}
        fade={pastPhoto}
        right={
          <>
            <PagePill
              kind="play"
              role="link"
              label={t('Original')}
              a11y={
                isVideo
                  ? t('Original video on {platform}', { platform })
                  : t('Original recipe on {platform}', { platform })
              }
              icon={<Play size={11} />}
              onPress={() => open(r.sourceUrl)}
            />
            <SystemButton
              kind="share"
              label={t('Share recipe')}
              onPress={() =>
                Share.share({
                  message: r.creator
                    ? t('{title} by {creator}: {url}', { title: r.title, creator: r.creator, url: r.sourceUrl })
                    : `${r.title}: ${r.sourceUrl}`,
                })
              }
            />
          </>
        }
      />
      <View
        style={[
          styles.bottomBar,
          { paddingBottom: underButtons },
          pages && { left: page },
          broad && { paddingHorizontal: (page - 520) / 2 },
        ]}
      >
        <EdgeGlass style={[styles.bottomGlass, { height: underButtons + 28 }]} />
        <GlassButton label={t('Add to Meals')} onPress={addToMeals} style={{ flex: 1 }} />
        <GlassButton
          main
          label={local ? t('Saved · Open') : t('Save to collection')}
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
      <Line style={styles.statValue}>{value}</Line>
      <Line style={[type.small, { fontSize: 11 }]}>{label}</Line>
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
  second: { paddingHorizontal: space.gutter, gap: 26 },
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
