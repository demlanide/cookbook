import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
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
  longDow,
  mealTypesOf,
  nextCandidate,
  parseDay,
  shortDow,
  shuffled,
  toneFor,
  weekDays,
  weekLabel,
  weekStart,
  type Collection,
  type DiscoverCard,
  type PlanSlot,
  type Recipe,
} from '@dinnershelf/shared';

import { Check, ChevronLeft, ChevronRight, Close, Plus, Search, Swap } from '@/components/icons';
import { RecipeArt } from '@/components/recipe-art';
import { SystemButton } from '@/components/system-button';
import { Chip, Display, Eyebrow, Italic, PrimaryButton, Sheet } from '@/components/ui';
import { addMeal, listMeals } from '@/db/meals';
import { getRecipe, listCollections, listRecipes } from '@/db/repo';
import { getSettings, saveSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { fetchList, fetchRecipe, saveFromDiscover, useRemote } from '@/lib/discover';
import { track } from '@/lib/events';
import { plural, recipeMeta } from '@/lib/format';
import { norm, searchText } from '@/lib/library-search';
import { color, font, space, type } from '@/theme';

/** A recipe the week can use: from the library, or from Discover and saved only when planned. */
type Item = {
  key: string;
  title: string;
  kcal: number | null;
  minutes: number | null;
  imageUri: string | null;
  tone: string;
  meta: string;
  /** The post it came from: the same recipe in the library and in Discover share it. */
  url: string | null;
  recipe?: Recipe;
  discoverId?: string;
};

/** Where recipes come from: the library topped up from Discover, one of the two, or a collection's id. */
type Source = 'mix' | 'mine' | 'popular' | (string & {});

type Pools = Record<PlanSlot, Item[]>;
const NO_POOLS: Pools = { breakfast: [], lunch: [], dinner: [] };

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

const fromLibrary = (r: Recipe): Item => ({
  key: r.id,
  title: r.title,
  kcal: r.nutrition?.kcal ?? null,
  minutes: r.totalMinutes,
  imageUri: r.imageUri,
  tone: r.tone,
  meta: recipeMeta(r),
  url: r.source.url ?? null,
  recipe: r,
});

const fromDiscover = (c: DiscoverCard): Item => ({
  key: c.id,
  title: c.title,
  kcal: c.kcal,
  minutes: c.totalMinutes,
  imageUri: c.imageUrl,
  tone: toneFor(c.id),
  meta: [c.totalMinutes ? `${c.totalMinutes} min` : '', c.kcal ? `${c.kcal} kcal` : ''].filter(Boolean).join(' · '),
  url: c.sourceUrl,
  discoverId: c.id,
});

const suits = (slot: PlanSlot) => (i: Item) => mealTypesOf(i.title, i.kcal).includes(slot);

/** Closes the sheet; opened straight from a link there is nothing behind it but Meals. */
const leave = () => (router.canGoBack() ? router.back() : router.replace('/meals'));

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
  const [daysOff, setDaysOff] = useState<Set<string>>(new Set());
  const [seed, setSeed] = useState(0);
  // What the cook changed over the suggestions; null is a meal they took out.
  const [changes, setChanges] = useState<Record<string, Item | null>>({});
  const [choosing, setChoosing] = useState<{ day: string; slot: PlanSlot } | null>(null);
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

  if (!collections || !recipes || !meals || !settings) return <View style={styles.screen} />;

  const slots = PLAN_SLOTS.filter((s) => settings.planSlots.includes(s));
  const waiting = usesPopular && popular.loading && !popular.data;
  const suggested = fillWeek({
    days,
    candidates: pools.auto,
    kcalGoal: settings.tracking ? settings.kcalGoal : null,
    // While Discover is loading, leave gaps for it instead of repeating what's here.
    repeat: !waiting,
  });
  const plan: Record<string, Item | null | undefined> = saving?.plan ?? { ...suggested, ...changes };

  const shownDays = days.filter((d) => d >= today && !daysOff.has(d));
  const lockedIn = (day: string, slot: PlanSlot) => meals.filter((m) => m.day === day && m.slot === slot);
  // Meals that were in the plan already stay as they are; saving's own additions don't count.
  const isLocked = (day: string, slot: PlanSlot) => !saving && lockedIn(day, slot).length > 0;
  const picks = shownDays.flatMap((day) =>
    slots.flatMap((slot) => {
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
  const swap = (day: string, slot: PlanSlot, current: Item) => {
    const next = nextCandidate(
      pools.auto[slot].filter((i) => i.key === current.key || fitsDay(i, day)),
      current.key,
      usedKeys,
    );
    if (next) change(day, slot, next);
    else setChoosing({ day, slot });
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
  const toggleSlot = (slot: PlanSlot) => {
    const next = PLAN_SLOTS.filter((s) => (s === slot ? !slots.includes(s) : slots.includes(s)));
    // One meal always stays on, or there would be nothing to plan.
    if (next.length) void saveSettings(db, { planSlots: next });
  };
  const toggleDay = (day: string) => {
    const next = new Set(daysOff);
    if (!next.delete(day)) next.add(day);
    setDaysOff(next);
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
      leave();
    } catch {
      setError('Couldn’t get all the recipes. Check your connection and try again.');
      setSaving(null);
    }
  };

  const sourceName =
    source === 'mix'
      ? recipes.length
        ? 'My recipes + popular'
        : 'Popular in Discover'
      : source === 'mine'
        ? 'Only my recipes'
        : source === 'popular'
          ? 'Popular in Discover'
          : (collections.find((c) => c.id === source)?.name ?? 'Collection');
  const picky = settings.diets.length > 0 || settings.allergies.length > 0;
  const canGoBack = start > thisWeek;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: 24 }]} pointerEvents={saving ? 'none' : 'auto'}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" onPress={shuffle} style={styles.pill}>
            <Swap size={15} />
            <Text style={styles.pillText}>Shuffle all</Text>
          </Pressable>
          <SystemButton kind="close" label="Close" onPress={() => leave()} />
        </View>

        <View style={{ gap: 6 }}>
          <Display size={36}>
            Plan my <Italic>week</Italic>
          </Display>
          <View style={styles.weekRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous week"
              disabled={!canGoBack}
              hitSlop={8}
              onPress={() => setStart(addDays(start, -7))}
              style={{ opacity: canGoBack ? 1 : 0.25 }}
            >
              <ChevronLeft size={16} />
            </Pressable>
            <Eyebrow>{weekLabel(start)}</Eyebrow>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next week"
              hitSlop={8}
              onPress={() => setStart(addDays(start, 7))}
            >
              <ChevronRight size={16} />
            </Pressable>
          </View>
        </View>

        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {PLAN_SLOTS.map((s) => (
              <Chip
                key={s}
                size={40}
                label={SLOT_LABEL[s]}
                selected={slots.includes(s)}
                onPress={() => toggleSlot(s)}
              />
            ))}
          </View>
          <View style={styles.dayToggles}>
            {days.map((d) => {
              const past = d < today;
              const on = !past && !daysOff.has(d);
              return (
                <Pressable
                  key={d}
                  accessibilityRole="button"
                  accessibilityLabel={longDow(parseDay(d))}
                  accessibilityState={{ selected: on, disabled: past }}
                  disabled={past}
                  onPress={() => toggleDay(d)}
                  style={[styles.dayToggle, on && styles.dayToggleOn, past && { opacity: 0.35 }]}
                >
                  <Text style={[styles.dayToggleText, on && { color: color.onTonal }]}>{shortDow(parseDay(d))}</Text>
                </Pressable>
              );
            })}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Recipes from: ${sourceName}. Change`}
            onPress={() => setPickingSource(true)}
            style={styles.sourceRow}
          >
            <View style={{ flex: 1 }}>
              <Text style={type.small}>Recipes from</Text>
              <Text style={type.bodyMedium}>{sourceName}</Text>
            </View>
            <ChevronRight size={16} color={color.borderStrong} />
          </Pressable>
          {usesPopular && picky && <Text style={type.small}>Popular picks fit your diet and allergies.</Text>}
        </View>

        {usesPopular && popular.error && (
          <Text style={[type.small, { fontSize: 14 }]}>
            {popular.error}{' '}
            <Text accessibilityRole="button" style={type.link} onPress={popular.reload}>
              Try again
            </Text>
          </Text>
        )}

        {shownDays.map((day) => {
          const kcal = dayKcal(day);
          return (
            <View key={day}>
              <View style={styles.dayHead}>
                <Display size={20}>
                  {longDow(parseDay(day))} <Italic>{parseDay(day).getDate()}</Italic>
                </Display>
                {settings.tracking && kcal > 0 && <Text style={type.small}>{fmt(kcal)} kcal</Text>}
              </View>
              {slots.map((slot) => {
                const item = plan[cellKey(day, slot)];
                const name = `${SLOT_LABEL[slot]}, ${longDow(parseDay(day))}`;
                if (isLocked(day, slot)) {
                  return (
                    <View key={slot} style={styles.row}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.slot}>{SLOT_LABEL[slot]} · already planned</Text>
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
                        accessibilityLabel={`Choose a recipe: ${name}`}
                        disabled={item === undefined && waiting}
                        onPress={() => setChoosing({ day, slot })}
                        style={styles.empty}
                      >
                        {item === undefined && waiting ? (
                          <Text style={type.small}>Finding {SLOT_LABEL[slot].toLowerCase()}…</Text>
                        ) : (
                          <>
                            <Plus size={13} />
                            <Text style={styles.pillText}>Choose {SLOT_LABEL[slot].toLowerCase()}</Text>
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
                      accessibilityLabel={`${name}: ${item.title}. Choose another`}
                      onPress={() => setChoosing({ day, slot })}
                      style={styles.card}
                    >
                      <RecipeArt imageUri={item.imageUri} tone={item.tone} style={styles.thumb} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.slot}>{SLOT_LABEL[slot]}</Text>
                        <Text style={styles.title} numberOfLines={2}>
                          {item.title}
                        </Text>
                        {!!item.meta && <Text style={type.small}>{item.meta}</Text>}
                      </View>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Swap ${item.title}`}
                      hitSlop={4}
                      onPress={() => swap(day, slot, item)}
                      style={styles.round}
                    >
                      <Swap size={16} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Take out ${item.title}`}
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
        {shownDays.length === 0 && <Text style={[type.small, { fontSize: 14 }]}>Pick at least one day to plan.</Text>}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 20) + 8 }]}>
        <Text style={[type.small, { textAlign: 'center' }, error ? { color: color.accent } : null]}>
          {error ??
            [
              settings.tracking && average > 0 ? `About ${fmt(average)} kcal a day` : '',
              newOnes ? `${plural(newOnes, 'new recipe')}` : '',
              picks.length ? 'with groceries' : '',
            ]
              .filter(Boolean)
              .join(' · ')}
        </Text>
        <PrimaryButton
          label={
            saving
              ? `Adding ${Math.min(saving.done + 1, saving.total)} of ${saving.total}…`
              : picks.length
                ? `Add ${plural(picks.length, 'meal')} to my plan`
                : 'Nothing to add yet'
          }
          onPress={save}
          disabled={!picks.length || !!saving}
          style={!picks.length && { opacity: 0.4 }}
        />
      </View>

      <ChooseSheet
        cell={choosing}
        items={choosing ? pools.choose[choosing.slot] : []}
        recipes={recipes}
        collections={collections}
        current={choosing ? plan[cellKey(choosing.day, choosing.slot)]?.key : undefined}
        usedOn={(key) => picks.filter((p) => p.item.key === key).map((p) => shortDow(parseDay(p.day)))}
        onPick={(item) => {
          if (choosing) change(choosing.day, choosing.slot, item);
          setChoosing(null);
        }}
        onClose={() => setChoosing(null)}
      />

      <Sheet visible={pickingSource} onClose={() => setPickingSource(false)} label="Recipes from">
        <Display size={24}>
          Recipes <Italic>from</Italic>
        </Display>
        <ScrollView style={{ maxHeight: 420 }}>
          {(
            [
              ...(recipes.length
                ? [
                    ['mix', 'My recipes + popular', 'Yours first, Discover fills the gaps'],
                    ['mine', 'Only my recipes', plural(recipes.length, 'recipe')],
                    ['popular', 'Popular in Discover', 'Something new every day'],
                  ]
                : [['mix', 'Popular in Discover', 'Your library is empty for now']]),
              ...collections
                .filter((c) => c.recipeCount > 0)
                .map((c) => [c.id, c.name, `Collection · ${plural(c.recipeCount, 'recipe')}`]),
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
                <Text style={type.bodyMedium}>{name}</Text>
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

/** The list's full height, and how much of the sheet is around it (title, search, paddings). */
const LIST_HEIGHT = 420;
const SHEET_CHROME = 200;

/** Height of the open keyboard, 0 when it's closed. */
function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardWillHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

/**
 * Pick the recipe for one meal; ones already in the week say on which day. The search looks past
 * the meal and the chosen source: through the whole library first, then all of Discover.
 */
function ChooseSheet({
  cell,
  items,
  recipes,
  collections,
  current,
  usedOn,
  onPick,
  onClose,
}: {
  cell: { day: string; slot: PlanSlot } | null;
  items: Item[];
  recipes: Recipe[];
  collections: Collection[];
  current: string | undefined;
  usedOn: (key: string) => string[];
  onPick: (item: Item) => void;
  onClose: () => void;
}) {
  // Keep the last meal on screen while the sheet slides away.
  const [shown, setShown] = useState({ cell, items });
  const [query, setQuery] = useState('');
  const listRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const search = (text: string) => {
    setQuery(text);
    listRef.current?.scrollTo({ y: 0, animated: false });
  };
  if (cell && (cell !== shown.cell || items !== shown.items)) {
    if (cell !== shown.cell) setQuery('');
    setShown({ cell, items });
  }

  const q = query.trim();
  // Discover is asked once the typing pauses; the library answers at once.
  const [asked, setAsked] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setAsked(q), q ? 300 : 0);
    return () => clearTimeout(timer);
  }, [q]);
  const remote = useRemote(
    async () => ({ q: asked, items: asked ? (await fetchList({ q: asked, limit: 100 })).items.map(fromDiscover) : [] }),
    [asked],
  );
  const found = useMemo(() => {
    const own = searchText(recipes, collections, q).map(fromLibrary);
    const urls = new Set(recipes.map((r) => r.source.url));
    const words = norm(q).split(' ').filter(Boolean);
    const inTitle = (i: Item) => words.filter((w) => norm(i.title).includes(w)).length;
    // Like the library: matches in the title first, then the most popular.
    const others = (remote.data?.q === q ? remote.data.items : [])
      .filter((i) => !urls.has(i.url))
      .sort((a, b) => inTitle(b) - inTitle(a));
    return [...own, ...others];
  }, [recipes, collections, q, remote.data]);
  const list = q ? found : shown.items;
  const answered = asked === q && remote.data?.q === q;
  const failed = !!q && !answered && asked === q && !!remote.error;

  const keyboard = useKeyboardHeight();
  const insets = useSafeAreaInsets();
  const room = useWindowDimensions().height - insets.top - keyboard - SHEET_CHROME;
  const listHeight = Math.max(140, Math.min(LIST_HEIGHT, room));
  return (
    <Sheet visible={cell !== null} onClose={onClose} label="Choose a recipe">
      {shown.cell && (
        <Display size={24}>
          {longDow(parseDay(shown.cell.day))} <Italic>{SLOT_LABEL[shown.cell.slot].toLowerCase()}</Italic>
        </Display>
      )}
      <View style={styles.search}>
        <Search size={16} />
        <TextInput
          value={query}
          onChangeText={search}
          placeholder="Search all recipes"
          placeholderTextColor={color.muted}
          accessibilityLabel="Search all recipes"
          style={styles.searchInput}
          autoCorrect={false}
          returnKeyType="search"
          maxLength={100}
        />
        {!!query && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            hitSlop={12}
            onPress={() => search('')}
          >
            <Close size={12} color={color.muted} />
          </Pressable>
        )}
      </View>
      {/* A steady height while searching, so the sheet doesn't jump with every letter. */}
      <ScrollView
        ref={listRef}
        style={q ? { height: listHeight } : { maxHeight: listHeight }}
        keyboardShouldPersistTaps="handled"
      >
        {list.map((i) => {
          const used = i.key === current ? [] : usedOn(i.key);
          return (
            <Pressable
              key={i.key}
              accessibilityRole="radio"
              accessibilityState={{ checked: i.key === current }}
              onPress={() => onPick(i)}
              style={styles.pickRow}
            >
              <RecipeArt imageUri={i.imageUri} tone={i.tone} style={styles.thumbSmall} />
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={styles.title} numberOfLines={1}>
                  {i.title}
                </Text>
                <Text style={type.small} numberOfLines={1}>
                  {[i.recipe ? 'In your library' : 'Discover', i.meta, used.length ? `also on ${used.join(', ')}` : '']
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
              {i.key === current && <Check size={16} />}
            </Pressable>
          );
        })}
        {failed ? (
          <Text style={styles.note}>
            {remote.error}{' '}
            <Text accessibilityRole="button" style={type.link} onPress={remote.reload}>
              Try again
            </Text>
          </Text>
        ) : q && !answered ? (
          <Text style={styles.note}>Searching Discover…</Text>
        ) : (
          list.length === 0 && (
            <Text style={styles.note}>
              {q
                ? 'No recipe matches that.'
                : 'No recipes for this meal here. Search all recipes, or try another source under “Recipes from”.'}
            </Text>
          )
        )}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space.gutter, paddingTop: 16, gap: 18 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  pill: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: color.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  pillText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  weekRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dayToggles: { flexDirection: 'row', gap: 6 },
  dayToggle: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayToggleOn: { backgroundColor: color.tonal, borderColor: color.tonal },
  dayToggleText: { fontFamily: font.medium, fontSize: 12, color: color.ink },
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
  thumbSmall: { width: 44, height: 44, borderRadius: 22, overflow: 'hidden' },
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
  footer: { paddingHorizontal: space.gutter, paddingTop: 10, gap: 8, borderTopWidth: 1, borderTopColor: color.line },
  search: {
    height: 46,
    borderRadius: 23,
    backgroundColor: color.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
  },
  searchInput: { flex: 1, fontFamily: font.body, fontSize: 15, color: color.ink },
  note: { ...type.small, fontSize: 14, lineHeight: 20, paddingVertical: 12 },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
});
