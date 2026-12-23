import { useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  PLAN_SLOTS,
  SLOT_LABEL,
  addDays,
  cellKey,
  dayKey,
  fillWeek,
  findConflicts,
  fitsDay,
  mealTypesOf,
  nextCandidate,
  parseDay,
  shuffled,
  weekDays,
  weekStart,
  type PlanSlot,
  type Recipe,
} from '@dinnershelf/shared';

import { Check, ChevronLeft, ChevronRight, Close, Plus, Swap } from '@/components/icons';
import { ModalBar, ModalFooter, ModalScroll, closeModal } from '@/components/modal';
import { RecipeArt } from '@/components/recipe-art';
import { Display, Eyebrow, Italic, PrimaryButton, Sheet } from '@/components/ui';
import { addMeal, listMeals } from '@/db/meals';
import { getRecipe, listCollections, listRecipes } from '@/db/repo';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { capital, date, gap, num, rich, t, tn } from '@/i18n';
import { fetchList, fetchRecipe, saveFromDiscover, useRemote } from '@/lib/discover';
import { track } from '@/lib/events';
import { fromDiscover, fromLibrary, openChoice, weekRange, type PlanItem as Item } from '@/lib/plan-choice';
import { color, font, type } from '@/theme';
import { Line } from '@/components/line';

/** Where recipes come from: the library topped up from Discover, one of the two, or a collection's id. */
type Source = 'mix' | 'mine' | 'popular' | (string & {});

type Pools = Record<PlanSlot, Item[]>;
const NO_POOLS: Pools = { breakfast: [], lunch: [], dinner: [] };

const fmt = (n: number) => num(Math.round(n));

const FINDING: Record<PlanSlot, string> = {
  breakfast: t('Finding breakfast…'),
  lunch: t('Finding lunch…'),
  dinner: t('Finding dinner…'),
};
const CHOOSE: Record<PlanSlot, string> = {
  breakfast: t('Choose breakfast'),
  lunch: t('Choose lunch'),
  dinner: t('Choose dinner'),
};

const suits = (slot: PlanSlot) => (i: Item) => mealTypesOf(i.title, i.kcal).includes(slot);

/** The most popular Discover recipes for each meal; ones that clash with diet or allergies are left out. */
async function fetchPopular(): Promise<Pools> {
  const lists = await Promise.all(PLAN_SLOTS.map((meal) => fetchList({ meal })));
  return Object.fromEntries(
    PLAN_SLOTS.map((slot, i) => [slot, lists[i].items.map(fromDiscover).filter(suits(slot))]),
  ) as Pools;
}

/**
 * Plan my week: every free day is filled from the start, and the cook changes what they don't like.
 * Their own recipes go first, popular ones from Discover fill the rest.
 */
export default function PlanWeekScreen() {
  const params = useLocalSearchParams<{ week?: string; collectionId?: string }>();
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const [today] = useState(() => dayKey(new Date()));
  const thisWeek = weekStart(parseDay(today));
  const [start, setStart] = useState(() => {
    const asked = weekStart(params.week ? parseDay(params.week) : new Date());
    return asked < thisWeek ? thisWeek : asked;
  });
  const [source, setSource] = useState<Source>(params.collectionId ?? 'mix');
  const [seed, setSeed] = useState(0);
  // What the cook changed over the suggestions; null is a meal they took out.
  const [changes, setChanges] = useState<Record<string, Item | null>>({});
  const [foot, setFoot] = useState(120);
  const [pickingSource, setPickingSource] = useState(false);
  // The plan as it was when saving began: saving adds recipes to the library, which would reshuffle it.
  const [saving, setSaving] = useState<{ plan: Record<string, Item>; done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const days = weekDays(start).map(dayKey);
  const from = days[0];
  const collections = useDbQuery(listCollections, []);
  // Copies whose creator had them taken down have nothing left to cook.
  const recipes = useDbQuery(async (d) => (await listRecipes(d)).filter((r) => !r.removedAt), []);
  const meals = useDbQuery((d) => listMeals(d, from, days[6]), [from]);
  const settings = useDbQuery(getSettings, []);
  const popular = useRemote(fetchPopular, []);

  const usesPopular = source === 'mix' || source === 'popular';

  // `auto`: what the week is filled from, best first. `choose`: everything on offer for a meal.
  const pools = useMemo(() => {
    const auto = { ...NO_POOLS };
    const choose = { ...NO_POOLS };
    if (!recipes || !settings) return { auto, choose };
    const inCollection = !['mix', 'mine', 'popular'].includes(source);
    const own = source === 'popular' ? [] : recipes.filter((r) => !inCollection || r.collectionIds.includes(source));
    const prefs = { diets: settings.diets, allergies: settings.allergies };
    const all = own.map(fromLibrary);
    // Something saved in spite of an allergy can be chosen, but is never suggested.
    const safe = all.filter((i) => findConflicts(i.recipe!.ingredients, prefs).length === 0);
    const urls = new Set(all.map((i) => i.url));
    for (const slot of PLAN_SLOTS) {
      const extra = usesPopular ? (popular.data?.[slot] ?? []).filter((i) => !urls.has(i.url)) : [];
      const fit = safe.filter(suits(slot));
      // A collection was picked on purpose: use it even when nothing in it looks like this meal.
      auto[slot] = [...shuffled(inCollection && !fit.length ? safe : fit, seed), ...shuffled(extra, seed)];
      const fitting = all.filter(suits(slot));
      choose[slot] = [...fitting, ...extra, ...all.filter((i) => !fitting.includes(i))];
    }
    return { auto, choose };
  }, [recipes, settings, popular.data, source, usesPopular, seed]);

  if (!collections || !recipes || !meals || !settings)
    return (
      <View style={styles.screen}>
        <ModalBar />
      </View>
    );

  const waiting = usesPopular && popular.loading && !popular.data;
  const suggested = fillWeek({
    days,
    candidates: pools.auto,
    kcalGoal: settings.tracking ? settings.kcalGoal : null,
    // While Discover is loading, leave gaps for it instead of repeating what's here.
    repeat: !waiting,
  });
  const plan: Record<string, Item | null | undefined> = saving?.plan ?? { ...suggested, ...changes };

  const shownDays = days.filter((d) => d >= today);
  const lockedIn = (day: string, slot: PlanSlot) => meals.filter((m) => m.day === day && m.slot === slot);
  // Meals that were in the plan already stay as they are; saving's own additions don't count.
  const isLocked = (day: string, slot: PlanSlot) => !saving && lockedIn(day, slot).length > 0;
  const picks = shownDays.flatMap((day) =>
    PLAN_SLOTS.flatMap((slot) => {
      const item = plan[cellKey(day, slot)];
      return item && !isLocked(day, slot) ? [{ day, slot, item }] : [];
    }),
  );
  const usedKeys = new Set(picks.map((p) => p.item.key));
  const dayKcal = (day: string) =>
    picks.filter((p) => p.day === day).reduce((n, p) => n + (p.item.kcal ?? 0), 0) +
    (saving ? 0 : meals.filter((m) => m.day === day).reduce((n, m) => n + (m.kcal ?? 0), 0));
  const filledDays = new Set(picks.map((p) => p.day)).size;
  const average = filledDays ? picks.reduce((n, p) => n + (p.item.kcal ?? 0), 0) / filledDays : 0;
  const newOnes = new Set(picks.filter((p) => p.item.discoverId).map((p) => p.item.key)).size;

  const change = (day: string, slot: PlanSlot, item: Item | null) =>
    setChanges({ ...changes, [cellKey(day, slot)]: item });
  const choose = (day: string, slot: PlanSlot) => {
    const used: Record<string, string[]> = {};
    for (const p of picks) (used[p.item.key] ??= []).push(date(parseDay(p.day), { weekday: 'short' }));
    openChoice({
      day,
      slot,
      items: pools.choose[slot],
      current: plan[cellKey(day, slot)]?.key,
      used,
      onPick: (item) => setChanges((c) => ({ ...c, [cellKey(day, slot)]: item })),
    });
  };
  const swap = (day: string, slot: PlanSlot, current: Item) => {
    const next = nextCandidate(
      pools.auto[slot].filter((i) => i.key === current.key || fitsDay(i, day)),
      current.key,
      usedKeys,
    );
    if (next) change(day, slot, next);
    else choose(day, slot);
  };
  const shuffle = () => {
    setChanges({});
    setSeed(seed + 1);
  };
  const pickSource = (s: Source) => {
    setSource(s);
    setChanges({});
    setSeed(0);
    setPickingSource(false);
  };
  const save = async () => {
    const chosen = picks;
    const items = [...new Map(chosen.map((p) => [p.item.key, p.item])).values()];
    const frozen = Object.fromEntries(chosen.map((p) => [cellKey(p.day, p.slot), p.item]));
    const total = items.length;
    setError(null);
    setSaving({ plan: frozen, done: 0, total });
    try {
      // Every recipe first, then the meals: losing the connection halfway leaves no half-made plan.
      const ready = new Map<string, Recipe>();
      for (const item of items) {
        const recipe =
          item.recipe ?? (await getRecipe(db, await saveFromDiscover(db, await fetchRecipe(item.discoverId!), [])));
        if (!recipe) throw new Error('The recipe was not saved');
        ready.set(item.key, recipe);
        setSaving({ plan: frozen, done: ready.size, total });
      }
      for (const p of chosen) {
        const recipe = ready.get(p.item.key)!;
        // A portion for everyone at the table.
        await addMeal(db, { day: p.day, slot: p.slot, recipe, servings: settings.household, groceries: true });
        track('meal_planned', { rcpId: recipe.rcpId });
      }
      track('discover_plan_week');
      closeModal();
    } catch {
      setError(t('Couldn’t get all the recipes. Check your connection and try again.'));
      setSaving(null);
    }
  };

  const sourceName =
    source === 'mix'
      ? recipes.length
        ? t('My recipes + popular')
        : t('Popular in Discover')
      : source === 'mine'
        ? t('Only my recipes')
        : source === 'popular'
          ? t('Popular in Discover')
          : (collections.find((c) => c.id === source)?.name ?? t('Collection'));
  const picky = settings.diets.length > 0 || settings.allergies.length > 0;
  const canGoBack = start > thisWeek;

  return (
    <View style={styles.screen}>
      <ModalBar left={[{ label: t('Shuffle all'), onPress: shuffle, disabled: !!saving }]} />
      <ModalScroll under={foot} pointerEvents={saving ? 'none' : 'auto'}>
        <View style={{ gap: 6 }}>
          <Display fit size={36}>
            {rich(t('Plan my *week*'), (s) => (
              <Italic>{s}</Italic>
            ))}
          </Display>
          <View style={styles.weekRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Previous week')}
              disabled={!canGoBack}
              hitSlop={8}
              onPress={() => setStart(addDays(start, -7))}
              style={{ opacity: canGoBack ? 1 : 0.25 }}
            >
              <ChevronLeft size={16} />
            </Pressable>
            <Eyebrow>{weekRange(start)}</Eyebrow>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Next week')}
              hitSlop={8}
              onPress={() => setStart(addDays(start, 7))}
            >
              <ChevronRight size={16} />
            </Pressable>
          </View>
        </View>

        <View style={{ gap: 10 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Recipes from: {source}. Change', { source: sourceName })}
            onPress={() => setPickingSource(true)}
            style={styles.sourceRow}
          >
            <View style={{ flex: 1 }}>
              <Line style={type.small}>{t('Recipes from')}</Line>
              <Line style={type.bodyMedium}>{sourceName}</Line>
            </View>
            <ChevronRight size={16} color={color.borderStrong} />
          </Pressable>
          {usesPopular && picky && <Line style={type.small}>{t('Popular picks fit your diet and allergies.')}</Line>}
        </View>

        {usesPopular && popular.error && (
          <Text style={[type.small, { fontSize: 14 }]}>
            {popular.error}
            {gap}
            <Text accessibilityRole="button" style={type.link} onPress={popular.reload}>
              {t('Try again')}
            </Text>
          </Text>
        )}

        {shownDays.map((day) => {
          const kcal = dayKcal(day);
          const weekday = capital(date(parseDay(day), { weekday: 'long' }));
          return (
            <View key={day}>
              <View style={styles.dayHead}>
                <Display fit size={20}>
                  {rich(t('{weekday} *{day}*', { weekday, day: parseDay(day).getDate() }), (s) => (
                    <Italic>{s}</Italic>
                  ))}
                </Display>
                {settings.tracking && kcal > 0 && <Line style={type.small}>{t('{n} kcal', { n: fmt(kcal) })}</Line>}
              </View>
              {PLAN_SLOTS.map((slot) => {
                const item = plan[cellKey(day, slot)];
                const name = t('{meal}, {day}', { meal: t(SLOT_LABEL[slot]), day: weekday });
                if (isLocked(day, slot)) {
                  return (
                    <View key={slot} style={styles.row}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Line style={styles.slot}>
                          {t(SLOT_LABEL[slot])} · {t('already planned')}
                        </Line>
                        <Text style={[styles.title, { color: color.muted }]} numberOfLines={1}>
                          {lockedIn(day, slot)
                            .map((m) => m.title)
                            .join(', ')}
                        </Text>
                      </View>
                    </View>
                  );
                }
                if (!item) {
                  return (
                    <View key={slot} style={styles.row}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('Choose a recipe: {meal}', { meal: name })}
                        disabled={item === undefined && waiting}
                        onPress={() => choose(day, slot)}
                        style={styles.empty}
                      >
                        {item === undefined && waiting ? (
                          <Line style={type.small}>{FINDING[slot]}</Line>
                        ) : (
                          <>
                            <Plus size={13} />
                            <Line style={styles.pillText}>{CHOOSE[slot]}</Line>
                          </>
                        )}
                      </Pressable>
                    </View>
                  );
                }
                return (
                  <View key={slot} style={styles.row}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('{meal}: {title}. Choose another', { meal: name, title: item.title })}
                      onPress={() => choose(day, slot)}
                      style={styles.card}
                    >
                      <RecipeArt imageUri={item.imageUri} tone={item.tone} style={styles.thumb} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Line style={styles.slot}>{t(SLOT_LABEL[slot])}</Line>
                        <Text style={styles.title} numberOfLines={2}>
                          {item.title}
                        </Text>
                        {!!item.meta && <Line style={type.small}>{item.meta}</Line>}
                      </View>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('Swap {title}', { title: item.title })}
                      hitSlop={4}
                      onPress={() => swap(day, slot, item)}
                      style={styles.round}
                    >
                      <Swap size={16} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('Take out {title}', { title: item.title })}
                      hitSlop={4}
                      onPress={() => change(day, slot, null)}
                      style={styles.round}
                    >
                      <Close size={13} />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          );
        })}
      </ModalScroll>

      <ModalFooter onHeight={setFoot}>
        <Text style={[type.small, { textAlign: 'center' }, error ? { color: color.accent } : null]}>
          {error ??
            [
              settings.tracking && average > 0 ? t('About {n} kcal a day', { n: fmt(average) }) : '',
              newOnes ? tn(newOnes, '{n} new recipe', '{n} new recipes') : '',
              picks.length ? t('with groceries') : '',
            ]
              .filter(Boolean)
              .join(' · ')}
        </Text>
        <PrimaryButton
          label={
            saving
              ? t('Adding {n} of {total}…', { n: Math.min(saving.done + 1, saving.total), total: saving.total })
              : picks.length
                ? tn(picks.length, 'Add {n} meal to my plan', 'Add {n} meals to my plan')
                : t('Nothing to add yet')
          }
          onPress={save}
          disabled={!picks.length || !!saving}
          style={!picks.length && { opacity: 0.4 }}
        />
      </ModalFooter>

      <Sheet visible={pickingSource} onClose={() => setPickingSource(false)} label={t('Recipes from')} flush>
        <Display fit size={24}>
          {rich(t('Recipes *from*'), (s) => (
            <Italic>{s}</Italic>
          ))}
        </Display>
        <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 20) }}>
          {(
            [
              ...(recipes.length
                ? [
                    ['mix', t('My recipes + popular'), t('Yours first, Discover fills the gaps')],
                    ['mine', t('Only my recipes'), tn(recipes.length, '{n} recipe', '{n} recipes')],
                    ['popular', t('Popular in Discover'), t('Something new every day')],
                  ]
                : [['mix', t('Popular in Discover'), t('Your library is empty for now')]]),
              ...collections
                .filter((c) => c.recipeCount > 0)
                .map((c) => [c.id, c.name, `${t('Collection')} · ${tn(c.recipeCount, '{n} recipe', '{n} recipes')}`]),
            ] as [Source, string, string][]
          ).map(([id, name, about]) => (
            <Pressable
              key={id}
              accessibilityRole="radio"
              accessibilityState={{ checked: source === id }}
              onPress={() => pickSource(id)}
              style={styles.pickRow}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Line style={type.bodyMedium}>{name}</Line>
                <Text style={type.small}>{about}</Text>
              </View>
              {source === id && <Check size={16} />}
            </Pressable>
          ))}
        </ScrollView>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  pillText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  weekRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: color.surface,
  },
  dayHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 72,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  card: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  slot: { fontFamily: font.medium, fontSize: 10, letterSpacing: 1, textTransform: 'uppercase', color: color.muted },
  title: { fontFamily: font.display, fontSize: 16, lineHeight: 20, color: color.ink },
  thumb: { width: 56, height: 56, borderRadius: 28, overflow: 'hidden' },
  round: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: color.borderStrong,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
});
