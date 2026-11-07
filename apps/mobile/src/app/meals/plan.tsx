import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  SLOT_LABEL,
  dayKey,
  longDow,
  parseDay,
  shortDow,
  weekDays,
  weekLabel,
  weekStart,
  type MealSlot,
  type Recipe,
} from '@dinnershelf/shared';

import { Check, ChevronLeft, ChevronRight, Close, Plus } from '@/components/icons';
import { RecipeArt } from '@/components/recipe-art';
import { CircleButton, Display, Eyebrow, Italic, PrimaryButton, Segmented, Sheet } from '@/components/ui';
import { addMeal, listMeals } from '@/db/meals';
import { listCollections, listRecipes } from '@/db/repo';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { plural, recipeMeta } from '@/lib/format';
import { color, font, space, type } from '@/theme';
import { track } from '@/lib/events';

type PlanSlot = Extract<MealSlot, 'breakfast' | 'lunch' | 'dinner'>;
const SLOTS: PlanSlot[] = ['breakfast', 'lunch', 'dinner'];
const PLURAL: Record<PlanSlot, string> = { breakfast: 'breakfasts', lunch: 'lunches', dinner: 'dinners' };

/** Fill a week's breakfasts, lunches or dinners from one collection. */
export default function PlanFromCollectionScreen() {
  const params = useLocalSearchParams<{ week?: string; collectionId?: string }>();
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const [collectionId, setCollectionId] = useState<string | null>(params.collectionId ?? null);
  const [slot, setSlot] = useState<PlanSlot>('dinner');
  // Recipe index in the collection, by slot and day.
  const [assign, setAssign] = useState<Record<PlanSlot, Record<string, number>>>({
    breakfast: {},
    lunch: {},
    dinner: {},
  });
  const [saving, setSaving] = useState(false);
  // The day whose recipe is being chosen.
  const [choosing, setChoosing] = useState<string | null>(null);
  const [start] = useState(() => weekStart(params.week ? parseDay(params.week) : new Date()));

  const days = weekDays(start);
  const from = dayKey(days[0]);
  const to = dayKey(days[6]);
  const collections = useDbQuery(listCollections, []);
  // Copies whose creator had them taken down have nothing left to cook.
  const recipes = useDbQuery(async (d) => (await listRecipes(d)).filter((r) => !r.removedAt), []);
  const meals = useDbQuery((d) => listMeals(d, from, to), [from, to]);
  const household = useDbQuery(getSettings, [])?.household ?? 1;
  if (!collections || !recipes || !meals) return <View style={styles.screen} />;

  const collection = collections.find((c) => c.id === collectionId);
  if (!collection) {
    const usable = collections.filter((c) => c.recipeCount > 0);
    return (
      <View style={styles.screen}>
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: 40 }]}>
          <View style={styles.header}>
            <View />
            <CircleButton onPress={() => router.back()} accessibilityLabel="Close">
              <Close size={14} />
            </CircleButton>
          </View>
          <View style={{ gap: 4 }}>
            <Eyebrow>Week of {weekLabel(start)}</Eyebrow>
            <Display size={36}>
              Plan from a <Italic>collection</Italic>
            </Display>
          </View>
          {usable.map((c) => (
            <Pressable
              key={c.id}
              accessibilityRole="button"
              onPress={() => setCollectionId(c.id)}
              style={styles.collectionRow}
            >
              <View style={[styles.collectionDot, { backgroundColor: c.tone }]} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.recipeTitle}>{c.name}</Text>
                <Text style={type.small}>{plural(c.recipeCount, 'recipe')}</Text>
              </View>
              <ChevronRight size={16} color={color.borderStrong} />
            </Pressable>
          ))}
          {usable.length === 0 && (
            <Text style={[type.small, { fontSize: 14, lineHeight: 20 }]}>
              Make a collection in your Library first, then plan the week from it here.
            </Text>
          )}
        </ScrollView>
      </View>
    );
  }

  const pool = recipes.filter((r) => r.collectionIds.includes(collection.id));
  const mine = assign[slot];
  const setMine = (m: Record<string, number>) => setAssign({ ...assign, [slot]: m });
  const lockedTitle = (k: string) => meals.find((m) => m.day === k && m.slot === slot)?.title ?? null;
  // The next recipe this slot isn't using yet, so a week doesn't repeat until it has to.
  const nextFree = (after: number, m: Record<string, number>) => {
    const used = new Set(Object.values(m));
    for (let k = 1; k <= pool.length; k++) {
      const idx = (after + k) % pool.length;
      if (!used.has(idx)) return idx;
    }
    return (after + 1) % pool.length;
  };
  const autoFill = () => {
    const m = { ...mine };
    let last = -1;
    for (const d of days) {
      const k = dayKey(d);
      if (lockedTitle(k) || m[k] !== undefined) continue;
      last = nextFree(last, m);
      m[k] = last;
    }
    setMine(m);
  };

  const picks = SLOTS.flatMap((s) =>
    Object.entries(assign[s]).flatMap(([k, idx]) => (pool[idx] ? [{ slot: s, day: k, recipe: pool[idx] }] : [])),
  );
  const slotsUsed = new Set(picks.map((p) => p.slot));
  // "Plan 5 dinners", "Plan 1 lunch", or "Plan 7 meals" across breakfasts, lunches and dinners.
  const addLabel =
    slotsUsed.size === 1
      ? `Plan ${picks.length} ${picks.length === 1 ? SLOT_LABEL[picks[0].slot].toLowerCase() : PLURAL[picks[0].slot]}`
      : `Plan ${plural(picks.length, 'meal')}`;
  // Days this slot already uses a recipe on, for the picker.
  const usedOn = (idx: number) =>
    days.filter((d) => mine[dayKey(d)] === idx && dayKey(d) !== choosing).map((d) => shortDow(d));

  const save = async () => {
    setSaving(true);
    try {
      for (const p of picks) {
        // A portion for everyone at the table.
        await addMeal(db, { day: p.day, slot: p.slot, recipe: p.recipe, servings: household, groceries: true });
        track('meal_planned', { rcpId: p.recipe.rcpId });
      }
      track('discover_plan_week');
      router.back();
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: 24 }]}>
        <View style={styles.header}>
          <CircleButton
            onPress={() => (params.collectionId ? router.back() : setCollectionId(null))}
            accessibilityLabel="Back to collections"
          >
            <ChevronLeft />
          </CircleButton>
          <Pressable accessibilityRole="button" onPress={autoFill} disabled={!pool.length} style={styles.autoBtn}>
            <Text style={styles.autoText}>Auto-fill free days</Text>
          </Pressable>
        </View>
        <View style={{ gap: 4 }}>
          <Eyebrow>Week of {weekLabel(start)}</Eyebrow>
          <Display size={36}>
            Plan from <Italic>{collection.name}</Italic>
          </Display>
          <Text style={type.small}>Pick a recipe from this collection for each day</Text>
        </View>

        <Segmented label="Meal" options={SLOTS.map((s) => [s, SLOT_LABEL[s]])} value={slot} onChange={setSlot} />

        <View>
          {days.map((d) => {
            const k = dayKey(d);
            const locked = lockedTitle(k);
            const idx = mine[k];
            const r = !locked && idx !== undefined ? pool[idx] : null;
            return (
              <View key={k} style={styles.dayRow}>
                <View style={styles.dayChip}>
                  <Text style={styles.dayDow}>{shortDow(d)}</Text>
                  <Text style={styles.dayNum}>{d.getDate()}</Text>
                </View>
                {locked ? (
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={type.small}>Already planned</Text>
                    <Text style={[styles.recipeTitle, { color: color.muted }]} numberOfLines={1}>
                      {locked}
                    </Text>
                  </View>
                ) : r ? (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${r.title} on ${shortDow(d)}, change`}
                      onPress={() => setChoosing(k)}
                      style={styles.assigned}
                    >
                      <RecipeArt imageUri={r.imageUri} tone={r.tone} style={styles.thumb} />
                      <View style={{ flex: 1, gap: 1 }}>
                        <Text style={styles.recipeTitle} numberOfLines={1}>
                          {r.title}
                        </Text>
                        <Text style={type.small}>{recipeMeta(r) || ' '}</Text>
                      </View>
                      <Text style={[type.link, { fontSize: 13 }]}>Change</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${r.title} from ${shortDow(d)}`}
                      hitSlop={8}
                      onPress={() => {
                        const m = { ...mine };
                        delete m[k];
                        setMine(m);
                      }}
                      style={styles.clear}
                    >
                      <Close size={12} />
                    </Pressable>
                  </>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    disabled={!pool.length}
                    onPress={() => setChoosing(k)}
                    style={styles.choose}
                  >
                    <Plus size={14} />
                    <Text style={styles.chooseText}>Choose a recipe</Text>
                  </Pressable>
                )}
              </View>
            );
          })}
        </View>
      </ScrollView>
      <View style={{ paddingHorizontal: space.gutter, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 20) + 8 }}>
        <PrimaryButton
          label={picks.length ? (saving ? 'Adding…' : addLabel) : 'Choose at least one recipe'}
          onPress={save}
          disabled={!picks.length || saving}
          style={!picks.length && { opacity: 0.4 }}
        />
      </View>

      <ChooseSheet
        day={choosing}
        slot={slot}
        recipes={pool}
        current={choosing ? mine[choosing] : undefined}
        usedOn={usedOn}
        onPick={(idx) => {
          if (choosing) setMine({ ...mine, [choosing]: idx });
          setChoosing(null);
        }}
        onClear={() => {
          if (choosing) {
            const m = { ...mine };
            delete m[choosing];
            setMine(m);
          }
          setChoosing(null);
        }}
        onClose={() => setChoosing(null)}
      />
    </View>
  );
}

/** Pick the recipe for one day from the collection; recipes already on other days say so. */
function ChooseSheet({
  day,
  slot,
  recipes,
  current,
  usedOn,
  onPick,
  onClear,
  onClose,
}: {
  day: string | null;
  slot: PlanSlot;
  recipes: Recipe[];
  current: number | undefined;
  usedOn: (idx: number) => string[];
  onPick: (idx: number) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  // Keep the last day on screen while the sheet slides away.
  const [shownDay, setShownDay] = useState(day);
  if (day && day !== shownDay) setShownDay(day);
  return (
    <Sheet visible={day !== null} onClose={onClose} label="Choose a recipe">
      <Display size={24}>
        {shownDay ? `${longDow(parseDay(shownDay))} ` : ''}
        <Italic>{SLOT_LABEL[slot].toLowerCase()}</Italic>
      </Display>
      <ScrollView style={{ maxHeight: 420 }}>
        {recipes.map((r, idx) => {
          const on = idx === current;
          const used = usedOn(idx);
          return (
            <Pressable
              key={r.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => onPick(idx)}
              style={styles.pickRow}
            >
              <RecipeArt imageUri={r.imageUri} tone={r.tone} style={styles.thumb} />
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={styles.recipeTitle} numberOfLines={1}>
                  {r.title}
                </Text>
                <Text style={type.small} numberOfLines={1}>
                  {[recipeMeta(r), used.length ? `Also on ${used.join(', ')}` : ''].filter(Boolean).join(' · ') || ' '}
                </Text>
              </View>
              {on && <Check size={16} />}
            </Pressable>
          );
        })}
      </ScrollView>
      {current !== undefined && (
        <Pressable accessibilityRole="button" onPress={onClear} hitSlop={6} style={{ alignSelf: 'center' }}>
          <Text style={[type.link, { color: color.accent }]}>Leave this day empty</Text>
        </Pressable>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space.gutter, paddingTop: 20, gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  autoBtn: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: color.border,
    justifyContent: 'center',
  },
  autoText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  collectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  collectionDot: { width: 52, height: 52, borderRadius: 26 },
  recipeTitle: { fontFamily: font.display, fontSize: 16, lineHeight: 20, color: color.ink },
  dayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 68,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  dayChip: { width: 44, alignItems: 'center' },
  dayDow: { fontFamily: font.medium, fontSize: 10, letterSpacing: 0.8, textTransform: 'uppercase', color: color.muted },
  dayNum: { fontFamily: font.semibold, fontSize: 17, color: color.ink },
  assigned: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  thumb: { width: 44, height: 44, borderRadius: 22, overflow: 'hidden' },
  clear: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choose: {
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
  chooseText: { fontFamily: font.medium, fontSize: 14, color: color.ink },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
});
