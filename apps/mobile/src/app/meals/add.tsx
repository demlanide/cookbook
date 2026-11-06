import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  MEAL_SLOTS,
  SLOT_LABEL,
  addDays,
  dayKey,
  longDow,
  parseDay,
  shortDow,
  weekDays,
  weekLabel,
  weekStart,
  type Collection,
  type MealSlot,
  type Recipe,
} from '@ladle/shared';

import { ChevronLeft, ChevronRight, Close, Search } from '@/components/icons';
import { RecipeArt } from '@/components/recipe-art';
import { CircleButton, Display, Eyebrow, Italic, PrimaryButton, Stepper, SwitchRow } from '@/components/ui';
import { addMeal, listMeals } from '@/db/meals';
import { listCollections, listRecipes } from '@/db/repo';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { plural, recipeMeta } from '@/lib/format';
import { searchText } from '@/lib/library-search';
import { color, font, space, type } from '@/theme';

// When nothing is chosen, a recipe goes to the first free one of these.
const SLOT_PREFERENCE: MealSlot[] = ['dinner', 'lunch', 'breakfast', 'snack'];
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

/** Puts a recipe on a day and meal. Opened from a recipe, or from an empty slot in Meals (then pick a recipe first). */
export default function AddToMealsScreen() {
  const params = useLocalSearchParams<{ recipeId?: string; servings?: string; day?: string; slot?: MealSlot }>();
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const recipes = useDbQuery(listRecipes, []);
  const collections = useDbQuery(listCollections, []);
  const settings = useDbQuery(getSettings, []);
  const [recipeId, setRecipeId] = useState<string | null>(params.recipeId ?? null);
  const [day, setDay] = useState(() => params.day ?? dayKey(new Date()));
  const [slot, setSlot] = useState<MealSlot | null>(params.slot ?? null);
  const [servings, setServings] = useState<number | null>(params.servings ? Number(params.servings) : null);
  const [groceries, setGroceries] = useState(true);
  const [saving, setSaving] = useState(false);

  const days = weekDays(weekStart(parseDay(day)));
  const from = dayKey(days[0]);
  const to = dayKey(days[6]);
  const meals = useDbQuery((d) => listMeals(d, from, to), [from, to]);

  if (!recipes || !collections || !settings || !meals) return <View style={styles.screen} />;
  const recipe = recipes.find((r) => r.id === recipeId);

  if (!recipe) {
    return (
      <RecipePicker recipes={recipes} collections={collections} onPick={(r) => setRecipeId(r.id)} slot={params.slot} />
    );
  }

  const taken = (k: string, s: MealSlot) => meals.some((m) => m.day === k && m.slot === s);
  const chosenSlot = slot ?? SLOT_PREFERENCE.find((s) => !taken(day, s)) ?? 'dinner';
  const serv = servings ?? recipe.servings;
  const kcal = recipe.nutrition?.kcal ?? 0;
  const dayTotal = meals.filter((m) => m.day === day).reduce((s, m) => s + (m.kcal ?? 0), 0);
  const after = dayTotal + kcal;
  const goal = settings.kcalGoal;
  const dayName = longDow(parseDay(day));
  const pct = (n: number) => `${Math.min(100, Math.round((n / goal) * 100))}%` as const;

  const save = async () => {
    setSaving(true);
    try {
      await addMeal(db, { day, slot: chosenSlot, recipe, servings: serv, groceries });
      router.back();
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: 24 }]}>
        <View style={styles.titleRow}>
          <Display size={28}>
            Add to <Italic>Meals</Italic>
          </Display>
          <CircleButton onPress={() => router.back()} accessibilityLabel="Close">
            <Close size={14} />
          </CircleButton>
        </View>

        <View style={styles.recipeCard}>
          <RecipeArt imageUri={recipe.imageUri} tone={recipe.tone} style={styles.recipeThumb} />
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={styles.recipeTitle} numberOfLines={1}>
              {recipe.title}
            </Text>
            <Text style={type.small}>
              {recipe.nutrition
                ? `${Math.round(recipe.nutrition.kcal)} kcal · ${Math.round(recipe.nutrition.protein)} g protein per serving`
                : 'No nutrition yet'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Change recipe"
            hitSlop={8}
            onPress={() => setRecipeId(null)}
          >
            <Text style={type.link}>Change</Text>
          </Pressable>
        </View>

        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Eyebrow>Day · {weekLabel(days[0])}</Eyebrow>
            <View style={{ flexDirection: 'row', gap: 16 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous week"
                hitSlop={10}
                onPress={() => setDay(dayKey(addDays(parseDay(day), -7)))}
              >
                <ChevronLeft size={14} color={color.muted} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next week"
                hitSlop={10}
                onPress={() => setDay(dayKey(addDays(parseDay(day), 7)))}
              >
                <ChevronRight size={14} color={color.muted} />
              </Pressable>
            </View>
          </View>
          <View accessibilityRole="radiogroup" accessibilityLabel="Day" style={{ flexDirection: 'row', gap: 5 }}>
            {days.map((d) => {
              const k = dayKey(d);
              const on = k === day;
              const total = meals.filter((m) => m.day === k).reduce((s, m) => s + (m.kcal ?? 0), 0);
              return (
                <Pressable
                  key={k}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${longDow(d)} ${d.getDate()}, ${fmt(total)} kcal planned`}
                  onPress={() => setDay(k)}
                  style={[styles.day, on && styles.on]}
                >
                  <Text style={[styles.dayDow, on && { color: color.onInk }]}>{shortDow(d)}</Text>
                  <Text style={[styles.dayNum, on && { color: color.onInk }]}>{d.getDate()}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ gap: 8 }}>
          <Eyebrow>Meal</Eyebrow>
          <View accessibilityRole="radiogroup" accessibilityLabel="Meal" style={{ flexDirection: 'row', gap: 6 }}>
            {MEAL_SLOTS.map((s) => {
              const on = s === chosenSlot;
              return (
                <Pressable
                  key={s}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => setSlot(s)}
                  style={[styles.slot, on && styles.on]}
                >
                  <Text style={[styles.slotName, on && { color: color.onInk }]}>{SLOT_LABEL[s]}</Text>
                  <Text style={[styles.slotNote, on && { color: color.onInk }]}>
                    {taken(day, s) ? 'planned' : 'free'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ gap: 1, flex: 1 }}>
            <Text style={type.bodyMedium}>Cooking for</Text>
            <Text style={type.small}>
              You eat 1 serving · {serv > 1 ? `${serv - 1} left as leftovers` : 'no leftovers'}
            </Text>
          </View>
          <Stepper
            value={String(serv)}
            onLess={() => setServings(Math.max(1, serv - 1))}
            onMore={() => setServings(Math.min(24, serv + 1))}
            lessLabel="Fewer servings"
            moreLabel="More servings"
          />
        </View>

        {settings.tracking && recipe.nutrition && (
          <View style={styles.budget}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={[type.small, { fontSize: 13 }]}>{dayName} after adding</Text>
              <Text style={[type.body, { fontSize: 13 }]}>
                <Text style={{ fontFamily: font.semibold }}>{fmt(after)}</Text> / {fmt(goal)} kcal
              </Text>
            </View>
            <View style={styles.bar}>
              <View style={{ width: pct(dayTotal), backgroundColor: color.ink }} />
              <View style={{ width: pct(Math.min(kcal, Math.max(0, goal - dayTotal))), backgroundColor: '#C98F6B' }} />
            </View>
            <Text style={type.small}>
              {goal - after >= 0
                ? `${fmt(goal - after)} kcal left for the day`
                : `${fmt(after - goal)} kcal over your goal`}
            </Text>
          </View>
        )}

        <SwitchRow
          title="Add ingredients to Groceries"
          note={`${plural(recipe.ingredients.length, 'item')}, merged with your list`}
          value={groceries}
          onChange={setGroceries}
        />
      </ScrollView>
      <View style={{ paddingHorizontal: space.gutter, paddingBottom: Math.max(insets.bottom, 20) + 8, paddingTop: 8 }}>
        <PrimaryButton
          label={saving ? 'Adding…' : `Add to ${dayName} · ${SLOT_LABEL[chosenSlot]}`}
          onPress={save}
          disabled={saving}
        />
      </View>
    </View>
  );
}

function RecipePicker({
  recipes,
  collections,
  onPick,
  slot,
}: {
  recipes: Recipe[];
  collections: Collection[];
  onPick: (r: Recipe) => void;
  slot?: MealSlot;
}) {
  const [q, setQ] = useState('');
  const [collectionId, setCollectionId] = useState<string | null>(null);
  // Collections with recipes in them, the pinned ones first, as quick filters under the search.
  const usable = collections
    .filter((c) => recipes.some((r) => r.collectionIds.includes(c.id)))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const current = usable.some((c) => c.id === collectionId) ? collectionId : null;
  const inCollection = current ? recipes.filter((r) => r.collectionIds.includes(current)) : recipes;
  const shown = searchText(inCollection, collections, q);
  return (
    <View style={styles.screen}>
      <View style={[styles.body, { paddingBottom: 8 }]}>
        <View style={styles.titleRow}>
          <Display size={28}>
            {slot ? `${SLOT_LABEL[slot]} ` : 'Pick a '}
            <Italic>{slot ? 'from Library' : 'recipe'}</Italic>
          </Display>
          <CircleButton onPress={() => router.back()} accessibilityLabel="Close">
            <Close size={14} />
          </CircleButton>
        </View>
        <View style={styles.search}>
          <Search size={16} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search your recipes"
            placeholderTextColor={color.muted}
            accessibilityLabel="Search your recipes"
            style={styles.searchInput}
            autoCorrect={false}
          />
        </View>
        {usable.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={{ marginHorizontal: -space.gutter }}
            contentContainerStyle={{ paddingHorizontal: space.gutter, gap: 8 }}
          >
            {[{ id: null, name: 'All' }, ...usable].map((c) => {
              const on = c.id === current;
              return (
                <Pressable
                  key={c.id ?? 'all'}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => setCollectionId(c.id)}
                  style={[styles.pill, on && styles.pillOn]}
                >
                  <Text style={[styles.pillText, on && { color: color.onInk }]}>{c.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: space.gutter, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
      >
        {shown.map((r) => (
          <Pressable key={r.id} accessibilityRole="button" onPress={() => onPick(r)} style={styles.pickRow}>
            <RecipeArt imageUri={r.imageUri} tone={r.tone} style={styles.recipeThumb} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.recipeTitle} numberOfLines={1}>
                {r.title}
              </Text>
              <Text style={type.small}>{recipeMeta(r) || ' '}</Text>
            </View>
            <ChevronRight size={16} color={color.borderStrong} />
          </Pressable>
        ))}
        {shown.length === 0 && (
          <Text style={[type.small, { paddingVertical: 20, textAlign: 'center' }]}>
            {recipes.length ? 'No recipe matches that.' : 'Save a recipe first, then plan it here.'}
          </Text>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space.gutter, paddingTop: 20, gap: 16 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  recipeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    paddingLeft: 8,
    paddingRight: 14,
    borderRadius: 30,
    backgroundColor: color.surface,
  },
  recipeThumb: { width: 44, height: 44, borderRadius: 22, overflow: 'hidden' },
  recipeTitle: { fontFamily: font.display, fontSize: 16, lineHeight: 20, color: color.ink },
  day: {
    flex: 1,
    height: 54,
    borderRadius: 27,
    borderWidth: 1,
    borderColor: color.borderSoft,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  on: { backgroundColor: color.ink, borderColor: color.ink },
  dayDow: {
    fontFamily: font.medium,
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: color.ink,
    opacity: 0.8,
  },
  dayNum: { fontFamily: font.semibold, fontSize: 16, lineHeight: 18, color: color.ink },
  slot: {
    flex: 1,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: color.borderSoft,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  slotName: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  slotNote: { fontFamily: font.medium, fontSize: 10, color: color.ink, opacity: 0.75 },
  budget: { paddingVertical: 14, paddingHorizontal: 16, borderRadius: 20, backgroundColor: color.surface, gap: 8 },
  bar: { height: 6, borderRadius: 3, backgroundColor: '#E2E1DC', overflow: 'hidden', flexDirection: 'row' },
  search: {
    height: 50,
    borderRadius: 25,
    backgroundColor: color.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
  },
  searchInput: { flex: 1, fontFamily: font.body, fontSize: 15, color: color.ink },
  pill: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: color.border,
    justifyContent: 'center',
  },
  pillOn: { backgroundColor: color.ink, borderColor: color.ink },
  pillText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
});
