import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import {
  MEAL_SLOTS,
  SLOT_LABEL,
  addDays,
  dayKey,
  dayTitle,
  macroGoals,
  parseDay,
  shortDow,
  weekDays,
  weekLabel,
  weekStart,
  type MealSlot,
} from '@dinnershelf/shared';

import { Basket, Check, ChevronLeft, ChevronRight, Plus } from '@/components/icons';
import { RecipeArt } from '@/components/recipe-art';
import { TAB_BAR_CLEARANCE } from '@/components/tab-bar';
import { TabHeader } from '@/components/tab-header';
import { CalorieNote } from '@/components/calorie-note';
import { useHealthConsent } from '@/components/health-consent';
import { Display, Italic, PrimaryButton, SecondaryButton, Sheet } from '@/components/ui';
import { WaterCard } from '@/components/water-card';
import { groceriesFromMeal, listMeals, removeMeal, setMealLogged, type MealEntry } from '@/db/meals';
import { getSettings, saveSettings, setWater } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { plural } from '@/lib/format';
import { snapMeal } from '@/lib/quick-start';
import { color, font, space, type } from '@/theme';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const sum = (xs: MealEntry[], k: 'kcal' | 'protein' | 'carbs' | 'fat') => xs.reduce((s, m) => s + (m[k] ?? 0), 0);

const couldntRemove = () => Alert.alert('Couldn’t remove the meal', 'Please try again.');

export default function MealsScreen() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const [today, setToday] = useState(() => new Date());
  const [week, setWeek] = useState(() => weekStart(new Date()));
  const [picked, setPicked] = useState<string | null>(null);
  const [actions, setActions] = useState<MealEntry | null>(null);
  // Taking a meal off the plan whose ingredients are on the grocery list, or that has leftovers:
  // ask first. The question takes over the same sheet; iOS can't open a second sheet while the
  // first one is still sliding away, and the screen would stop answering.
  const [removing, setRemoving] = useState<{ meal: MealEntry; count: number } | null>(null);
  // What to do once the sheet is gone (open the cook screen…).
  const next = useRef<(() => void) | null>(null);
  const closeActions = (then?: () => void) => {
    next.current = then ?? null;
    setActions(null);
    setRemoving(null);
  };
  const afterActionsClose = () => {
    const then = next.current;
    next.current = null;
    then?.();
  };
  const remove = async (meal: MealEntry) => {
    const count = await groceriesFromMeal(db, meal.id);
    if (count === 0 && meal.laterMeals === 0) {
      closeActions();
      await removeMeal(db, meal.id).catch(couldntRemove);
    } else {
      setRemoving({ meal, count });
    }
  };

  // Coming back to the tab on a new day moves "today" along.
  useFocusEffect(
    useCallback(() => {
      setToday(new Date());
    }, []),
  );

  // "Snap a photo" on the widget: straight to the camera, with nothing else moving under it.
  const { snap } = useLocalSearchParams<{ snap?: string }>();
  useEffect(() => {
    if (snap !== '1') return;
    router.setParams({ snap: undefined });
    void snapMeal();
  }, [snap]);

  const days = weekDays(week);
  const from = dayKey(days[0]);
  const to = dayKey(days[6]);
  // The weeks on either side too: they're half in view while the strip is dragged, and a swipe
  // lands on data that's already here.
  const around = useDbQuery((d) => listMeals(d, dayKey(addDays(days[0], -7)), dayKey(addDays(days[6], 7))), [from]);
  const meals = around?.filter((m) => m.day >= from && m.day <= to);
  const settings = useDbQuery(getSettings, []);
  // Tracking that was on before anyone asked (an older build, another device): ask once here.
  const health = useHealthConsent(settings);
  const needsConsent = !!settings && (settings.tracking || settings.trackWater) && !settings.healthConsentAt;
  const asked = useRef(false);
  useEffect(() => {
    if (!needsConsent || asked.current) return;
    asked.current = true;
    void health.ensure().then((ok) => {
      if (!ok) void saveSettings(db, { tracking: false, trackWater: false });
    });
  }, [needsConsent, health, db]);
  if (!meals || !settings) return <View style={styles.screen} />;

  const todayKey = dayKey(today);
  const selected =
    picked && picked >= from && picked <= to ? picked : todayKey >= from && todayKey <= to ? todayKey : from;
  const selDate = days.find((d) => dayKey(d) === selected)!;
  const dayMeals = meals.filter((m) => m.day === selected);
  const eaten = dayMeals.filter((m) => m.logged);
  const planned = dayMeals.filter((m) => !m.logged);
  const goal = settings.kcalGoal;
  const weekEmpty = meals.length === 0;
  // Something logged or planned doesn't mean the week is: offer the rest while a day ahead has no dinner.
  const daysLeft = days.some(
    (d) => dayKey(d) >= dayKey(today) && !meals.some((m) => m.day === dayKey(d) && m.slot === 'dinner'),
  );

  // Another week keeps the same weekday picked, as Calendar does; "This week" goes back to today.
  const shiftWeek = (n: number) => {
    if (n === 0) return;
    const offset = days.findIndex((d) => dayKey(d) === selected);
    const next = addDays(week, 7 * n);
    setWeek(next);
    setPicked(dayKey(addDays(next, Math.max(0, offset))));
  };
  const backToThisWeek = () => {
    setWeek(weekStart(new Date()));
    setPicked(null);
  };
  const thisWeek = weekStart(new Date());
  const weeksAway = Math.round((week.getTime() - thisWeek.getTime()) / (7 * 86_400_000));
  const relative =
    weeksAway === 0 ? 'This week' : weeksAway === 1 ? 'Next week' : weeksAway === -1 ? 'Last week' : null;

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + 12,
          paddingBottom: TAB_BAR_CLEARANCE,
          paddingHorizontal: space.gutter,
          gap: 14,
        }}
      >
        <TabHeader
          title="Meals"
          eyebrow={relative ?? `Week of ${weekLabel(week)}`}
          actions={
            !weekEmpty && (
              <Pressable accessibilityRole="button" onPress={() => router.navigate('/groceries')} style={styles.shop}>
                <Basket size={15} />
                <Text style={styles.shopText}>Shop week</Text>
              </Pressable>
            )
          }
        />

        <View style={styles.weekRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous week"
            hitSlop={8}
            onPress={() => shiftWeek(-1)}
            style={styles.weekBtn}
          >
            <ChevronLeft size={16} />
          </Pressable>
          <Text style={styles.weekText}>{weekLabel(week)}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next week"
            hitSlop={8}
            onPress={() => shiftWeek(1)}
            style={styles.weekBtn}
          >
            <ChevronRight size={16} />
          </Pressable>
          {weeksAway !== 0 && (
            <Pressable accessibilityRole="button" hitSlop={8} onPress={backToThisWeek} style={{ marginLeft: 'auto' }}>
              <Text style={type.link}>This week</Text>
            </Pressable>
          )}
        </View>

        <WeekPager
          week={week}
          onWeek={(w) => shiftWeek(Math.round((w.getTime() - week.getTime()) / (7 * 86_400_000)))}
          renderWeek={(start) => (
            <View accessibilityRole="tablist" accessibilityLabel="Days" style={styles.days}>
              {weekDays(start).map((d) => {
                const key = dayKey(d);
                // The neighbours show the same weekday picked, so the strip doesn't jump on landing.
                const on = key === selected || (dayKey(start) !== from && d.getDay() === selDate.getDay());
                const list = (around ?? []).filter((m) => m.day === key);
                const total = sum(list, 'kcal');
                const pct = settings.tracking ? Math.min(1, total / goal) : Math.min(1, list.length / 4);
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${dayTitle(d, today)}, ${list.length ? `${fmt(total)} kcal planned` : 'nothing planned'}`}
                    onPress={() => setPicked(key)}
                    style={[
                      styles.day,
                      on ? styles.dayOn : null,
                      key === todayKey && !on && { borderColor: color.ink },
                    ]}
                  >
                    <Text style={[styles.dayDow, on && { color: color.onTonal }]}>{shortDow(d)}</Text>
                    <Text style={[styles.dayNum, on && { color: color.onTonal }]}>{d.getDate()}</Text>
                    <View style={[styles.dayTrack, { backgroundColor: on ? '#CFC7B7' : color.borderSoft }]}>
                      <View
                        style={{
                          width: `${Math.round(pct * 100)}%`,
                          height: 3,
                          backgroundColor: color.accent,
                        }}
                      />
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        />

        {weekEmpty ? (
          <>
            <View style={styles.leftRow}>
              <Text style={[type.small, { fontSize: 13 }]}>{dayTitle(selDate, today)}</Text>
              {settings.tracking && (
                <Text style={[type.body, { fontSize: 13 }]}>
                  <Text style={{ fontFamily: font.display, fontSize: 22 }}>{fmt(goal)}</Text> kcal left
                </Text>
              )}
            </View>
            <View style={styles.emptyCard}>
              <Display size={26} style={{ textAlign: 'center' }}>
                Nothing <Italic>planned yet</Italic>
              </Display>
              <Text style={[type.small, { fontSize: 13, lineHeight: 19, textAlign: 'center' }]}>
                We fill the week with recipes for you, and the grocery list too. Or just log what you eat.
              </Text>
              <PrimaryButton
                label="Plan my week"
                onPress={() => router.push({ pathname: '/meals/plan', params: { week: from } })}
                style={{ alignSelf: 'stretch', height: 52 }}
              />
            </View>
          </>
        ) : (
          <DaySummary
            title={dayTitle(selDate, today)}
            tracking={settings.tracking}
            goal={goal}
            eaten={eaten}
            planned={planned}
            macros={macroGoals(goal, settings.macroSplit)}
          />
        )}

        <View>
          {MEAL_SLOTS.map((slot) => {
            const inSlot = dayMeals.filter((m) => m.slot === slot);
            if (!inSlot.length) return <EmptySlot key={slot} slot={slot} day={selected} />;
            return inSlot.map((m) => (
              <MealRow
                key={m.id}
                meal={m}
                onToggle={() => setMealLogged(db, m, !m.logged)}
                onOpen={() =>
                  m.recipeId
                    ? router.push(`/recipe/${m.recipeId}`)
                    : router.push({ pathname: '/meals/quick', params: { id: m.id } })
                }
                onMore={() => setActions(m)}
              />
            ));
          })}
        </View>

        {settings.trackWater && (
          <WaterCard
            glasses={settings.water[selected] ?? 0}
            goal={settings.waterGoal}
            onChange={(n) => setWater(db, selected, n)}
          />
        )}

        {!weekEmpty && daysLeft && (
          <SecondaryButton
            label="Plan the rest of the week"
            onPress={() => router.push({ pathname: '/meals/plan', params: { week: from } })}
            style={{ height: 48 }}
          />
        )}
        <SecondaryButton
          label="Quick add: snack, coffee, eating out"
          icon={<Plus size={15} />}
          onPress={() => router.push({ pathname: '/meals/quick', params: { day: selected } })}
          style={{ height: 48 }}
        />
      </ScrollView>

      <Sheet
        visible={actions !== null}
        onClose={() => closeActions()}
        afterClose={afterActionsClose}
        label={removing ? 'Remove from Meals' : 'Meal actions'}
      >
        {removing ? (
          <View style={{ gap: 12, paddingTop: 6 }}>
            <Display size={26}>
              {removing.count > 0 ? (
                <>
                  Its groceries are <Italic>on your list</Italic>
                </>
              ) : (
                <>
                  Remove this <Italic>cooking?</Italic>
                </>
              )}
            </Display>
            <Text style={[type.body, { color: color.muted, lineHeight: 21 }]}>
              {[
                removing.meal.laterMeals > 0
                  ? `Its ${plural(removing.meal.laterMeals, 'meal')} of leftovers go too.`
                  : null,
                removing.count > 0
                  ? `${removing.meal.title} added ${plural(removing.count, 'ingredient')} to Groceries. Take them off the list too, or keep them for something else?`
                  : null,
              ]
                .filter(Boolean)
                .join(' ')}
            </Text>
            <PrimaryButton
              label={removing.count > 0 ? 'Remove meal and its groceries' : 'Remove meal and leftovers'}
              tone="danger"
              onPress={() => {
                const id = removing.meal.id;
                closeActions();
                removeMeal(db, id).catch(couldntRemove);
              }}
            />
            {removing.count > 0 && (
              <SecondaryButton
                label="Remove meal, keep groceries"
                onPress={() => {
                  const id = removing.meal.id;
                  closeActions();
                  removeMeal(db, id, { keepGroceries: true }).catch(couldntRemove);
                }}
              />
            )}
            <Pressable accessibilityRole="button" onPress={() => closeActions()} style={{ alignSelf: 'center' }}>
              <Text style={type.link}>Keep it in Meals</Text>
            </Pressable>
          </View>
        ) : actions ? (
          <>
            <Text style={[type.small, { fontSize: 13 }]}>
              {SLOT_LABEL[actions.slot]} · {actions.title}
            </Text>
            <View>
              {actions.recipeId && (
                <SheetRow
                  label="Open recipe"
                  onPress={() => {
                    const id = actions.recipeId!;
                    closeActions(() => router.push(`/recipe/${id}`));
                  }}
                />
              )}
              {!actions.recipeId && (
                <SheetRow
                  label="See what's in it"
                  onPress={() => {
                    const id = actions.id;
                    closeActions(() => router.push({ pathname: '/meals/quick', params: { id } }));
                  }}
                />
              )}
              {actions.recipeId && !actions.cookId && (
                <SheetRow
                  label="Cook it now"
                  onPress={() => {
                    const params = { id: actions.recipeId!, servings: String(actions.servings) };
                    closeActions(() => router.push({ pathname: '/recipe/[id]/cook', params }));
                  }}
                />
              )}
              <SheetRow
                label={actions.logged ? 'Mark as not eaten' : 'Mark as eaten'}
                onPress={() => {
                  closeActions();
                  setMealLogged(db, actions, !actions.logged);
                }}
              />
              <SheetRow label="Remove from Meals" danger onPress={() => remove(actions)} />
            </View>
            <SecondaryButton label="Cancel" onPress={() => closeActions()} />
          </>
        ) : null}
      </Sheet>
      {health.sheet}
    </View>
  );
}

function DaySummary({
  title,
  tracking,
  goal,
  eaten,
  planned,
  macros,
}: {
  title: string;
  tracking: boolean;
  goal: number;
  eaten: MealEntry[];
  planned: MealEntry[];
  macros: { protein: number; carbs: number; fat: number };
}) {
  const eatenKcal = sum(eaten, 'kcal');
  const plannedKcal = sum(planned, 'kcal');
  if (!tracking) {
    return (
      <View style={[styles.summary, { flexDirection: 'row', justifyContent: 'space-between' }]}>
        <Text style={[type.small, { fontSize: 13 }]}>{title}</Text>
        <Text style={[type.small, { fontSize: 13 }]}>
          <Text style={{ color: color.ink, fontFamily: font.medium }}>{fmt(eatenKcal)}</Text> eaten ·{' '}
          <Text style={{ color: color.ink, fontFamily: font.medium }}>{fmt(plannedKcal)}</Text> planned kcal
        </Text>
      </View>
    );
  }
  const R = 47;
  const C = 2 * Math.PI * R;
  const eFrac = Math.min(1, eatenKcal / goal);
  const pFrac = Math.min(1, (eatenKcal + plannedKcal) / goal);
  const left = goal - eatenKcal;
  const macroRows: [string, number, number][] = [
    ['Protein', sum(eaten, 'protein'), macros.protein],
    ['Carbs', sum(eaten, 'carbs'), macros.carbs],
    ['Fat', sum(eaten, 'fat'), macros.fat],
  ];
  return (
    <View style={styles.summary}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <View
          accessible
          accessibilityLabel={`${fmt(eatenKcal)} kcal eaten and ${fmt(plannedKcal)} planned of ${fmt(goal)}`}
          style={{ width: 108, height: 108 }}
        >
          <Svg width={108} height={108} viewBox="0 0 108 108">
            <Circle cx={54} cy={54} r={R} fill="none" stroke="#E2E1DC" strokeWidth={7} />
            {pFrac > 0 && (
              <Circle
                cx={54}
                cy={54}
                r={R}
                fill="none"
                stroke="#D8B79A"
                strokeWidth={7}
                strokeLinecap="round"
                strokeDasharray={`${C * pFrac} ${C}`}
                transform="rotate(-90 54 54)"
              />
            )}
            {eFrac > 0 && (
              <Circle
                cx={54}
                cy={54}
                r={R}
                fill="none"
                stroke={color.mark}
                strokeWidth={7}
                strokeLinecap="round"
                strokeDasharray={`${C * eFrac} ${C}`}
                transform="rotate(-90 54 54)"
              />
            )}
          </Svg>
          <View style={styles.ringCenter}>
            <Text style={{ fontFamily: font.display, fontSize: 26, lineHeight: 30, color: color.ink }}>
              {fmt(Math.abs(left))}
            </Text>
            <Text style={styles.ringLabel}>{left >= 0 ? 'kcal left' : 'kcal over'}</Text>
          </View>
        </View>
        <View style={{ flex: 1, gap: 8 }}>
          <Text style={{ fontFamily: font.displayItalic, fontSize: 17, color: color.ink }}>{title}</Text>
          <Legend dot={color.mark} label="Eaten" value={fmt(eatenKcal)} />
          <Legend dot="#D8B79A" label="Planned" value={fmt(plannedKcal)} />
          <View style={[styles.legendRow, { paddingTop: 6, borderTopWidth: 1, borderTopColor: '#E2E1DC' }]}>
            <Text style={[type.small, { fontSize: 13 }]}>Goal</Text>
            <Text style={styles.legendValue}>{fmt(goal)}</Text>
          </View>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {macroRows.map(([name, val, g]) => (
          <View key={name} style={{ flex: 1, gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={[type.small, { fontSize: 11 }]}>{name}</Text>
              <Text style={{ fontFamily: font.medium, fontSize: 11, color: color.ink }}>
                {Math.round(val)}/{g}g
              </Text>
            </View>
            <View style={styles.macroTrack}>
              <View
                style={{
                  width: `${Math.min(100, Math.round((val / g) * 100))}%`,
                  height: 4,
                  backgroundColor: color.mark,
                }}
              />
            </View>
          </View>
        ))}
      </View>
      <CalorieNote where="day" />
    </View>
  );
}

function Legend({ dot, label, value }: { dot: string; label: string; value: string }) {
  return (
    <View style={styles.legendRow}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} />
        <Text style={[type.small, { fontSize: 13 }]}>{label}</Text>
      </View>
      <Text style={styles.legendValue}>{value}</Text>
    </View>
  );
}

function MealRow({
  meal,
  onToggle,
  onOpen,
  onMore,
}: {
  meal: MealEntry;
  onToggle: () => void;
  onOpen: () => void;
  onMore: () => void;
}) {
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityHint="Long press for more"
        accessibilityActions={[{ name: 'longpress', label: 'More actions' }]}
        onAccessibilityAction={onMore}
        onPress={onOpen}
        onLongPress={onMore}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}
      >
        {meal.recipeId ? (
          <RecipeArt imageUri={meal.imageUri} tone={meal.tone ?? color.surface} style={styles.thumb} />
        ) : (
          <View style={[styles.thumb, { backgroundColor: color.surface }]} />
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.rowEyebrow} numberOfLines={1}>
            {SLOT_LABEL[meal.slot]}
            {meal.cookId ? ` · Leftovers${meal.cookDay ? ` · ${shortDow(parseDay(meal.cookDay))}` : ''}` : ''}
            {!meal.cookId && meal.laterMeals > 0 ? ` · +${meal.laterMeals} later` : ''}
            {meal.kcal !== null ? ` · ${Math.round(meal.kcal)} kcal` : ''}
          </Text>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {meal.title}
          </Text>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: meal.logged }}
        accessibilityLabel={meal.logged ? `Eaten: ${meal.title}. Tap to undo` : `Log ${meal.title} as eaten`}
        onPress={onToggle}
        hitSlop={6}
        style={[styles.logBtn, meal.logged && { backgroundColor: color.tonal }]}
      >
        {meal.logged ? <Check size={14} color={color.onTonal} /> : <Text style={styles.logText}>Log</Text>}
      </Pressable>
    </View>
  );
}

function EmptySlot({ slot, day }: { slot: MealSlot; day: string }) {
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Add ${SLOT_LABEL[slot].toLowerCase()} from Library`}
        onPress={() => router.push({ pathname: '/meals/add', params: { day, slot } })}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}
      >
        <View style={[styles.thumb, styles.thumbEmpty]}>
          <Plus size={16} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.rowEyebrow}>{SLOT_LABEL[slot]}</Text>
          <Text style={[type.link, { fontSize: 14 }]}>Add from Library</Text>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Quick add ${SLOT_LABEL[slot].toLowerCase()}`}
        hitSlop={8}
        onPress={() => router.push({ pathname: '/meals/quick', params: { day, slot } })}
      >
        <Text style={[type.small, { fontSize: 13 }]}>Quick add</Text>
      </Pressable>
    </View>
  );
}

function SheetRow({
  label,
  note,
  danger,
  onPress,
}: {
  label: string;
  note?: string;
  danger?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.sheetRow}>
      <Text style={[type.bodyMedium, danger && { color: color.accent }]}>{label}</Text>
      {note ? <Text style={type.small}>{note}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  shop: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: color.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  shopText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  days: { flexDirection: 'row', gap: 5 },
  weekRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: -6 },
  weekBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekText: { fontFamily: font.medium, fontSize: 14, color: color.ink, minWidth: 110, textAlign: 'center' },
  day: {
    flex: 1,
    height: 70,
    borderRadius: 35,
    borderWidth: 1,
    borderColor: color.borderSoft,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  dayOn: { backgroundColor: color.tonal, borderColor: color.tonal },
  dayDow: {
    fontFamily: font.medium,
    fontSize: 10,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: color.ink,
    opacity: 0.8,
  },
  dayNum: { fontFamily: font.semibold, fontSize: 17, lineHeight: 19, color: color.ink },
  dayTrack: { width: 20, height: 3, borderRadius: 2, overflow: 'hidden' },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: color.surface,
  },
  emptyCard: {
    paddingVertical: 22,
    paddingHorizontal: 20,
    borderRadius: 28,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: color.borderStrong,
    alignItems: 'center',
    gap: 10,
  },
  summary: { borderRadius: 24, backgroundColor: color.surface, paddingVertical: 14, paddingHorizontal: 16, gap: 14 },
  ringCenter: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  ringLabel: {
    fontFamily: font.medium,
    fontSize: 10,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: color.muted,
  },
  legendRow: { flexDirection: 'row', justifyContent: 'space-between' },
  legendValue: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  macroTrack: { height: 4, borderRadius: 2, backgroundColor: '#E2E1DC', overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  thumb: { width: 46, height: 46, borderRadius: 23, overflow: 'hidden' },
  thumbEmpty: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: color.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowEyebrow: {
    fontFamily: font.medium,
    fontSize: 10,
    letterSpacing: 1.6,
    textTransform: 'uppercase',
    color: color.muted,
  },
  rowTitle: { fontFamily: font.display, fontSize: 17, lineHeight: 21, color: color.ink },
  logBtn: {
    minWidth: 44,
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  sheetRow: { minHeight: 56, justifyContent: 'center', gap: 1, borderBottomWidth: 1, borderBottomColor: color.line },
});

/** Weeks the strip can page through, either side of this one: about five years. */
const PAGER_WEEKS = 260;

/**
 * The week strip pages sideways like Calendar's: the neighbouring weeks sit on either side, the
 * finger drags the next one into view and it settles on a whole week. The arrows and "This week"
 * scroll it the same way.
 */
function WeekPager({
  week,
  onWeek,
  renderWeek,
}: {
  week: Date;
  onWeek: (start: Date) => void;
  renderWeek: (start: Date) => React.ReactNode;
}) {
  const { width } = useWindowDimensions();
  // Weeks are counted from a fixed one, so a page's index never changes while the app is open.
  const [origin] = useState(() => addDays(weekStart(new Date()), -7 * PAGER_WEEKS));
  const indexOf = (d: Date) => Math.round((d.getTime() - origin.getTime()) / (7 * 86_400_000));
  const weeks = useMemo(() => Array.from({ length: PAGER_WEEKS * 2 + 1 }, (_, i) => addDays(origin, 7 * i)), [origin]);
  const list = useRef<FlatList<Date>>(null);
  const shown = useRef(indexOf(week));

  // Moved by the arrows or "This week": scroll there, gliding for a week or two, jumping for more.
  const target = indexOf(week);
  useEffect(() => {
    if (target === shown.current) return;
    const far = Math.abs(target - shown.current) > 2;
    shown.current = target;
    list.current?.scrollToIndex({ index: target, animated: !far });
  }, [target]);

  const settle = (x: number) => {
    const i = Math.max(0, Math.min(weeks.length - 1, Math.round(x / width)));
    if (i === shown.current) return;
    shown.current = i;
    onWeek(weeks[i]);
  };

  return (
    <FlatList
      ref={list}
      data={weeks}
      // New picks and new data reach the weeks in view.
      extraData={renderWeek}
      horizontal
      pagingEnabled
      decelerationRate="fast"
      showsHorizontalScrollIndicator={false}
      initialScrollIndex={target}
      getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
      initialNumToRender={3}
      windowSize={3}
      maxToRenderPerBatch={3}
      keyExtractor={(d) => dayKey(d)}
      onMomentumScrollEnd={(e) => settle(e.nativeEvent.contentOffset.x)}
      // Full width, so the next week slides in from the screen's edge, not the margin's.
      style={{ marginHorizontal: -space.gutter }}
      renderItem={({ item }) => <View style={{ width, paddingHorizontal: space.gutter }}>{renderWeek(item)}</View>}
    />
  );
}
