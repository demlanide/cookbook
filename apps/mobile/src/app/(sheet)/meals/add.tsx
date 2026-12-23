import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  MEAL_SLOTS,
  SLOT_LABEL,
  addDays,
  dayKey,
  parseDay,
  weekDays,
  weekStart,
  type Collection,
  type MealSlot,
  type Recipe,
} from '@dinnershelf/shared';

import { ChevronLeft, ChevronRight } from '@/components/icons';
import { DockSearch, ModalBar, ModalDock, ModalFooter, ModalScroll } from '@/components/modal';
import { RecipeArt } from '@/components/recipe-art';
import { Display, Eyebrow, Italic, PrimaryButton, Stepper, SwitchRow } from '@/components/ui';
import { addMeal, listMeals } from '@/db/meals';
import { listCollections, listRecipes } from '@/db/repo';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { capital, commas, date, num, rich, t, tn } from '@/i18n';
import { recipeMeta } from '@/lib/format';
import { searchText } from '@/lib/library-search';
import { SLOT_INLINE, weekRange } from '@/lib/plan-choice';
import { useKeyboardOverlap } from '@/lib/use-keyboard';
import { color, font, space, type } from '@/theme';
import { track } from '@/lib/events';
import { Line } from '@/components/line';

// When nothing is chosen, a recipe goes to the first free one of these.
const SLOT_PREFERENCE: MealSlot[] = ['dinner', 'lunch', 'breakfast', 'snack'];

/** "4 now, 8 for 4 more meals" / "1 now, 2 spare" — what the portions are for. */
function portionsNote(serv: number, household: number, laterMeals: number): string {
  const now = Math.min(serv, household);
  const later = Math.min(serv - now, household * laterMeals);
  const spare = serv - now - later;
  const parts = [t('{n} now', { n: now })];
  if (laterMeals)
    parts.push(tn(laterMeals, '{portions} for {n} more meal', '{portions} for {n} more meals', { portions: later }));
  if (spare > 0) parts.push(t('{n} spare', { n: spare }));
  if (serv < household * (1 + laterMeals)) parts.push(t('not enough for everyone'));
  return `${commas(parts)} · ${t('your log counts 1 a meal')}`;
}
const fmt = (n: number) => num(Math.round(n));

/** Puts a recipe on a day and meal. Opened from a recipe, or from an empty slot in Meals (then pick a recipe first). */
export default function AddToMealsScreen() {
  const params = useLocalSearchParams<{ recipeId?: string; servings?: string; day?: string; slot?: MealSlot }>();
  const db = useSQLiteContext();
  const [foot, setFoot] = useState(100);
  // Copies whose creator had them taken down have nothing left to cook.
  const recipes = useDbQuery(async (d) => (await listRecipes(d)).filter((r) => !r.removedAt), []);
  const collections = useDbQuery(listCollections, []);
  const settings = useDbQuery(getSettings, []);
  const [recipeId, setRecipeId] = useState<string | null>(params.recipeId ?? null);
  const [day, setDay] = useState(() => params.day ?? dayKey(new Date()));
  const [slot, setSlot] = useState<MealSlot | null>(params.slot ?? null);
  const [servings, setServings] = useState<number | null>(params.servings ? Number(params.servings) : null);
  const [groceries, setGroceries] = useState(true);
  // Cook once, eat again: later days eating from this cooking, and which meal they take.
  const [later, setLater] = useState<string[]>([]);
  const [laterSlotPick, setLaterSlot] = useState<MealSlot | null>(null);
  const [saving, setSaving] = useState(false);

  const days = weekDays(weekStart(parseDay(day)));
  const from = dayKey(days[0]);
  // A week past the chosen day too, for planning leftovers into next week.
  const to = dayKey(addDays(parseDay(day), 7) > days[6] ? addDays(parseDay(day), 7) : days[6]);
  const meals = useDbQuery((d) => listMeals(d, from, to), [from, to]);

  if (!recipes || !collections || !settings || !meals)
    return (
      <View style={styles.screen}>
        <ModalBar />
      </View>
    );
  const recipe = recipes.find((r) => r.id === recipeId);

  if (!recipe) {
    return (
      <RecipePicker recipes={recipes} collections={collections} onPick={(r) => setRecipeId(r.id)} slot={params.slot} />
    );
  }

  const taken = (k: string, s: MealSlot) => meals.some((m) => m.day === k && m.slot === s);
  const chosenSlot = slot ?? SLOT_PREFERENCE.find((s) => !taken(day, s)) ?? 'dinner';
  const household = Math.max(1, settings.household);
  // Everyone eats a portion at each meal: now, and at every meal of leftovers.
  const needed = household * (1 + later.length);
  const serv = servings ?? needed;
  const laterSlot: MealSlot = laterSlotPick ?? (chosenSlot === 'dinner' ? 'lunch' : chosenSlot);
  const nextDays = Array.from({ length: 6 }, (_, i) => dayKey(addDays(parseDay(day), i + 1)));
  const toggleLater = (k: string) => {
    setLater((l) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k].sort()));
    setServings(null);
  };
  const kcal = recipe.nutrition?.kcal ?? 0;
  const dayTotal = meals.filter((m) => m.day === day).reduce((s, m) => s + (m.kcal ?? 0), 0);
  const after = dayTotal + kcal;
  const goal = settings.kcalGoal;
  const dayName = date(parseDay(day), { weekday: 'long' });
  const pct = (n: number) => `${Math.min(100, Math.round((n / goal) * 100))}%` as const;

  const save = async () => {
    setSaving(true);
    try {
      await addMeal(db, {
        day,
        slot: chosenSlot,
        recipe,
        servings: serv,
        groceries,
        later: later.map((k) => ({ day: k, slot: laterSlot })),
        portions: household,
      });
      track('meal_planned', { rcpId: recipe.rcpId });
      router.back();
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.screen}>
      <ModalBar />
      <ModalScroll under={foot} contentContainerStyle={{ gap: 16 }}>
        <Display fit size={36}>
          {rich(t('Add to *Meals*'), (s) => (
            <Italic>{s}</Italic>
          ))}
        </Display>

        <View style={styles.recipeCard}>
          <RecipeArt imageUri={recipe.imageUri} tone={recipe.tone} style={styles.recipeThumb} />
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={styles.recipeTitle} numberOfLines={1}>
              {recipe.title}
            </Text>
            <Line style={type.small}>
              {recipe.nutrition
                ? t('{kcal} kcal · {protein} g protein per serving', {
                    kcal: Math.round(recipe.nutrition.kcal),
                    protein: Math.round(recipe.nutrition.protein),
                  })
                : t('No nutrition yet')}
            </Line>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Change recipe')}
            hitSlop={8}
            onPress={() => setRecipeId(null)}
          >
            <Line style={type.link}>{t('Change')}</Line>
          </Pressable>
        </View>

        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Eyebrow>
              {t('Day')} · {weekRange(days[0])}
            </Eyebrow>
            <View style={{ flexDirection: 'row', gap: 16 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('Previous week')}
                hitSlop={10}
                onPress={() => setDay(dayKey(addDays(parseDay(day), -7)))}
              >
                <ChevronLeft size={14} color={color.muted} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('Next week')}
                hitSlop={10}
                onPress={() => setDay(dayKey(addDays(parseDay(day), 7)))}
              >
                <ChevronRight size={14} color={color.muted} />
              </Pressable>
            </View>
          </View>
          <View accessibilityRole="radiogroup" accessibilityLabel={t('Day')} style={{ flexDirection: 'row', gap: 5 }}>
            {days.map((d) => {
              const k = dayKey(d);
              const on = k === day;
              const total = meals.filter((m) => m.day === k).reduce((s, m) => s + (m.kcal ?? 0), 0);
              return (
                <Pressable
                  key={k}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={t('{weekday} {day}, {kcal} kcal planned', {
                    weekday: date(d, { weekday: 'long' }),
                    day: d.getDate(),
                    kcal: fmt(total),
                  })}
                  onPress={() => setDay(k)}
                  style={[styles.day, on && styles.on]}
                >
                  <Line style={[styles.dayDow, on && { color: color.onTonal }]}>{date(d, { weekday: 'short' })}</Line>
                  <Text style={[styles.dayNum, on && { color: color.onTonal }]}>{d.getDate()}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ gap: 8 }}>
          <Eyebrow>{t('Meal')}</Eyebrow>
          <View accessibilityRole="radiogroup" accessibilityLabel={t('Meal')} style={{ flexDirection: 'row', gap: 6 }}>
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
                  <Line style={[styles.slotName, on && { color: color.onTonal }]}>{t(SLOT_LABEL[s])}</Line>
                  <Line style={[styles.slotNote, on && { color: color.onTonal }]}>
                    {taken(day, s) ? t('planned') : t('free')}
                  </Line>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ gap: 10 }}>
          <View style={{ gap: 2 }}>
            <Line style={type.bodyMedium}>{t('Eat it again')}</Line>
            <Text style={type.small}>
              {household > 1
                ? tn(
                    household,
                    'Cook once, have the rest later. Pick the days; {n} portion each.',
                    'Cook once, have the rest later. Pick the days; {n} portions each.',
                  )
                : t('Cook once, have the rest later. Pick the days.')}
            </Text>
          </View>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t('Leftovers for')}
            style={{ flexDirection: 'row', gap: 6 }}
          >
            {(['breakfast', 'lunch', 'dinner'] as MealSlot[]).map((s) => {
              const on = s === laterSlot;
              return (
                <Pressable
                  key={s}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => setLaterSlot(s)}
                  style={[styles.laterSlot, on && styles.on]}
                >
                  <Line style={[styles.slotName, on && { color: color.onTonal }]}>{t(SLOT_LABEL[s])}</Line>
                </Pressable>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', gap: 5 }}>
            {nextDays.map((k) => {
              const d = parseDay(k);
              const on = later.includes(k);
              const busy = taken(k, laterSlot);
              const which = { day: date(d, { weekday: 'long' }), meal: SLOT_INLINE[laterSlot] };
              return (
                <Pressable
                  key={k}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={busy ? t('{day} {meal}, already planned', which) : t('{day} {meal}', which)}
                  onPress={() => toggleLater(k)}
                  style={[styles.day, on && styles.on]}
                >
                  <Line style={[styles.dayDow, on && { color: color.onTonal }]}>{date(d, { weekday: 'short' })}</Line>
                  <Text style={[styles.dayNum, on && { color: color.onTonal }]}>{d.getDate()}</Text>
                  {busy && !on && <View style={styles.busyDot} />}
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ gap: 1, flex: 1 }}>
            <Line style={type.bodyMedium}>{t('Portions to cook')}</Line>
            <Text style={type.small}>{portionsNote(serv, household, later.length)}</Text>
          </View>
          <Stepper
            value={String(serv)}
            onLess={() => setServings(Math.max(1, serv - 1))}
            onMore={() => setServings(Math.min(48, serv + 1))}
            lessLabel={t('Fewer portions')}
            moreLabel={t('More portions')}
          />
        </View>

        {settings.tracking && recipe.nutrition && (
          <View style={styles.budget}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Line style={[type.small, { fontSize: 13 }]}>{capital(t('{day} after adding', { day: dayName }))}</Line>
              <Line style={[type.body, { fontSize: 13 }]}>
                {rich(t('*{n}* / {goal} kcal', { n: fmt(after), goal: fmt(goal) }), (s) => (
                  <Line style={{ fontFamily: font.semibold }}>{s}</Line>
                ))}
              </Line>
            </View>
            <View style={styles.bar}>
              <View style={{ width: pct(dayTotal), backgroundColor: color.mark }} />
              <View style={{ width: pct(Math.min(kcal, Math.max(0, goal - dayTotal))), backgroundColor: '#C98F6B' }} />
            </View>
            <Line style={type.small}>
              {goal - after >= 0
                ? t('{n} kcal left for the day', { n: fmt(goal - after) })
                : t('{n} kcal over your goal', { n: fmt(after - goal) })}
            </Line>
          </View>
        )}

        <SwitchRow
          title={t('Add ingredients to Groceries')}
          note={tn(recipe.ingredients.length, '{n} item, merged with your list', '{n} items, merged with your list')}
          value={groceries}
          onChange={setGroceries}
        />
      </ModalScroll>
      <ModalFooter onHeight={setFoot}>
        <PrimaryButton
          label={saving ? t('Adding…') : t('Add to {day} · {meal}', { day: dayName, meal: t(SLOT_LABEL[chosenSlot]) })}
          onPress={save}
          disabled={saving}
        />
      </ModalFooter>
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
  const [dock, setDock] = useState(90);
  const root = useRef<ComponentRef<typeof View>>(null);
  const keyboard = useKeyboardOverlap(root);
  const [collectionId, setCollectionId] = useState<string | null>(null);
  // Collections with recipes in them, the pinned ones first, as quick filters under the search.
  const usable = collections
    .filter((c) => recipes.some((r) => r.collectionIds.includes(c.id)))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const current = usable.some((c) => c.id === collectionId) ? collectionId : null;
  const inCollection = current ? recipes.filter((r) => r.collectionIds.includes(current)) : recipes;
  const shown = searchText(inCollection, collections, q);
  return (
    <View ref={root} style={styles.screen}>
      <ModalBar />
      <ModalScroll under={dock} keyboardDismissMode="on-drag" contentContainerStyle={{ gap: 0 }}>
        <Display size={36} fit>
          {rich(slot ? t('{meal} *from Library*', { meal: t(SLOT_LABEL[slot]) }) : t('Pick a *recipe*'), (s) => (
            <Italic>{s}</Italic>
          ))}
        </Display>
        <View style={{ height: 14 }} />
        {usable.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={{ marginHorizontal: -space.gutter, marginBottom: 6 }}
            contentContainerStyle={{ paddingHorizontal: space.gutter, gap: 8 }}
          >
            {[{ id: null, name: t('All') }, ...usable].map((c) => {
              const on = c.id === current;
              return (
                <Pressable
                  key={c.id ?? 'all'}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => setCollectionId(c.id)}
                  style={[styles.pill, on && styles.pillOn]}
                >
                  <Text style={[styles.pillText, on && { color: color.onTonal }]}>{c.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
        {shown.map((r) => (
          <Pressable key={r.id} accessibilityRole="button" onPress={() => onPick(r)} style={styles.pickRow}>
            <RecipeArt imageUri={r.imageUri} tone={r.tone} style={styles.recipeThumb} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.recipeTitle} numberOfLines={1}>
                {r.title}
              </Text>
              <Line style={type.small}>{recipeMeta(r) || ' '}</Line>
            </View>
            <ChevronRight size={16} color={color.borderStrong} />
          </Pressable>
        ))}
        {shown.length === 0 && (
          <Line style={[type.small, { paddingVertical: 20, textAlign: 'center' }]}>
            {recipes.length ? t('No recipe matches that.') : t('Save a recipe first, then plan it here.')}
          </Line>
        )}
      </ModalScroll>
      <ModalDock keyboard={keyboard} onHeight={setDock}>
        <DockSearch value={q} onChange={setQ} placeholder={t('Search your recipes')} />
      </ModalDock>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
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
  laterSlot: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  busyDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: color.accent,
  },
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
  on: { backgroundColor: color.tonal, borderColor: color.tonal },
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
  pill: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: color.border,
    justifyContent: 'center',
  },
  pillOn: { backgroundColor: color.tonal, borderColor: color.tonal },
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
