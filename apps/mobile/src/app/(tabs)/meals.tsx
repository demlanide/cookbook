import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import {
  MEAL_SLOTS,
  SLOT_LABEL,
  addDays,
  dayKey,
  macroGoals,
  parseDay,
  weekDays,
  weekStart,
  type MealSlot,
} from '@dinnershelf/shared';

import { Basket, Check, ChevronLeft, ChevronRight, Plus } from '@/components/icons';
import { RecipeArt } from '@/components/recipe-art';
import { Pages } from '@/components/pages';
import { useTabClearance } from '@/components/tab-bar';
import { TabHeader } from '@/components/tab-header';
import { CalorieNote } from '@/components/calorie-note';
import { useHealthConsent } from '@/components/health-consent';
import { Display, Italic, PrimaryButton, SecondaryButton, Sheet } from '@/components/ui';
import { WaterCard } from '@/components/water-card';
import { groceriesFromMeal, listMeals, removeMeal, setMealLogged, type MealEntry } from '@/db/meals';
import { getSettings, saveSettings, setWater } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { capital, date, gap, num, rich, t, tn } from '@/i18n';
import { weekRange } from '@/lib/plan-choice';
import { snapMeal } from '@/lib/quick-start';
import { useScreen } from '@/lib/screen';
import { color, font, space, type } from '@/theme';
import { Line } from '@/components/line';

const fmt = (n: number) => num(Math.round(n));
const sum = (xs: MealEntry[], k: 'kcal' | 'protein' | 'carbs' | 'fat') => xs.reduce((s, m) => s + (m[k] ?? 0), 0);

const couldntRemove = () => Alert.alert(t('Couldn’t remove the meal'), t('Please try again.'));

/** "Tuesday, Nov 3", or "Today, Tuesday Nov 3". */
const dayTitle = (d: Date, today: Date) =>
  dayKey(d) === dayKey(today)
    ? t('Today, {weekday} {date}', {
        weekday: date(d, { weekday: 'long' }),
        date: date(d, { month: 'short', day: 'numeric' }),
      })
    : capital(date(d, { weekday: 'long', month: 'short', day: 'numeric' }));

const ADD_FROM_LIBRARY: Record<MealSlot, string> = {
  breakfast: t('Add breakfast from Library'),
  lunch: t('Add lunch from Library'),
  snack: t('Add snack from Library'),
  dinner: t('Add dinner from Library'),
};
const QUICK_ADD: Record<MealSlot, string> = {
  breakfast: t('Quick add breakfast'),
  lunch: t('Quick add lunch'),
  snack: t('Quick add snack'),
  dinner: t('Quick add dinner'),
};

export default function MealsScreen() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const clearance = useTabClearance();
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
    weeksAway === 0 ? t('This week') : weeksAway === 1 ? t('Next week') : weeksAway === -1 ? t('Last week') : null;

  return (
    <View style={styles.screen}>
      <Pages
        top={insets.top + 12}
        bottom={clearance}
        gap={14}
        left={
          <>
            <TabHeader
              title={t('Meals')}
              eyebrow={relative ?? t('Week of {dates}', { dates: weekRange(week) })}
              actions={
                !weekEmpty && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.navigate('/groceries')}
                    style={styles.shop}
                  >
                    <Basket size={15} />
                    <Line style={styles.shopText}>{t('Shop week')}</Line>
                  </Pressable>
                )
              }
            />

            <View style={styles.weekRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('Previous week')}
                hitSlop={8}
                onPress={() => shiftWeek(-1)}
                style={styles.weekBtn}
              >
                <ChevronLeft size={16} />
              </Pressable>
              <Line style={styles.weekText}>{weekRange(week)}</Line>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('Next week')}
                hitSlop={8}
                onPress={() => shiftWeek(1)}
                style={styles.weekBtn}
              >
                <ChevronRight size={16} />
              </Pressable>
              {weeksAway !== 0 && (
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={backToThisWeek}
                  style={{ marginLeft: 'auto' }}
                >
                  <Line style={type.link}>{t('This week')}</Line>
                </Pressable>
              )}
            </View>

            <WeekPager
              week={week}
              onWeek={(w) => shiftWeek(Math.round((w.getTime() - week.getTime()) / (7 * 86_400_000)))}
              renderWeek={(start) => (
                <View accessibilityRole="tablist" accessibilityLabel={t('Days')} style={styles.days}>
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
                        accessibilityLabel={
                          list.length
                            ? t('{day}, {n} kcal planned', { day: dayTitle(d, today), n: fmt(total) })
                            : t('{day}, nothing planned', { day: dayTitle(d, today) })
                        }
                        onPress={() => setPicked(key)}
                        style={[
                          styles.day,
                          on ? styles.dayOn : null,
                          key === todayKey && !on && { borderColor: color.ink },
                        ]}
                      >
                        <Line style={[styles.dayDow, on && { color: color.onTonal }]}>
                          {date(d, { weekday: 'short' })}
                        </Line>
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
                  <Line style={[type.small, { fontSize: 13 }]}>{dayTitle(selDate, today)}</Line>
                  {settings.tracking && (
                    <Line style={[type.body, { fontSize: 13 }]}>
                      {rich(t('*{n}* kcal left', { n: fmt(goal) }), (s) => (
                        <Text style={{ fontFamily: font.display, fontSize: 22 }}>{s}</Text>
                      ))}
                    </Line>
                  )}
                </View>
                <View style={styles.emptyCard}>
                  <Display fit size={26} style={{ textAlign: 'center' }}>
                    {rich(t('Nothing *planned yet*'), (s) => (
                      <Italic>{s}</Italic>
                    ))}
                  </Display>
                  <Text style={[type.small, { fontSize: 13, lineHeight: 19, textAlign: 'center' }]}>
                    {t('We fill the week with recipes for you, and the grocery list too. Or just log what you eat.')}
                  </Text>
                  <PrimaryButton
                    label={t('Plan my week')}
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
          </>
        }
        right={
          <>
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
                label={t('Plan the rest of the week')}
                onPress={() => router.push({ pathname: '/meals/plan', params: { week: from } })}
                style={{ height: 48 }}
              />
            )}
            <SecondaryButton
              label={t('Quick add: snack, coffee, eating out')}
              icon={<Plus size={15} />}
              onPress={() => router.push({ pathname: '/meals/quick', params: { day: selected } })}
              style={{ height: 48 }}
            />
          </>
        }
      />

      <Sheet
        visible={actions !== null}
        onClose={() => closeActions()}
        afterClose={afterActionsClose}
        label={removing ? t('Remove from Meals') : t('Meal actions')}
      >
        {removing ? (
          <View style={{ gap: 12, paddingTop: 6 }}>
            <Display size={26} fit>
              {rich(removing.count > 0 ? t('Its groceries are *on your list*') : t('Remove this *cooking?*'), (s) => (
                <Italic>{s}</Italic>
              ))}
            </Display>
            <Text style={[type.body, { color: color.muted, lineHeight: 21 }]}>
              {[
                removing.meal.laterMeals > 0
                  ? tn(
                      removing.meal.laterMeals,
                      'Its {n} meal of leftovers go too.',
                      'Its {n} meals of leftovers go too.',
                    )
                  : null,
                removing.count > 0
                  ? tn(
                      removing.count,
                      '{title} added {n} ingredient to Groceries. Take them off the list too, or keep them for something else?',
                      '{title} added {n} ingredients to Groceries. Take them off the list too, or keep them for something else?',
                      { title: removing.meal.title },
                    )
                  : null,
              ]
                .filter(Boolean)
                .join(gap)}
            </Text>
            <PrimaryButton
              label={removing.count > 0 ? t('Remove meal and its groceries') : t('Remove meal and leftovers')}
              tone="danger"
              onPress={() => {
                const id = removing.meal.id;
                closeActions();
                removeMeal(db, id).catch(couldntRemove);
              }}
            />
            {removing.count > 0 && (
              <SecondaryButton
                label={t('Remove meal, keep groceries')}
                onPress={() => {
                  const id = removing.meal.id;
                  closeActions();
                  removeMeal(db, id, { keepGroceries: true }).catch(couldntRemove);
                }}
              />
            )}
            <Pressable accessibilityRole="button" onPress={() => closeActions()} style={{ alignSelf: 'center' }}>
              <Line style={type.link}>{t('Keep it in Meals')}</Line>
            </Pressable>
          </View>
        ) : actions ? (
          <>
            <Line style={[type.small, { fontSize: 13 }]}>
              {t(SLOT_LABEL[actions.slot])} · {actions.title}
            </Line>
            <View>
              {actions.recipeId && (
                <SheetRow
                  label={t('Open recipe')}
                  onPress={() => {
                    const id = actions.recipeId!;
                    closeActions(() => router.push(`/recipe/${id}`));
                  }}
                />
              )}
              {!actions.recipeId && (
                <SheetRow
                  label={t("See what's in it")}
                  onPress={() => {
                    const id = actions.id;
                    closeActions(() => router.push({ pathname: '/meals/quick', params: { id } }));
                  }}
                />
              )}
              {actions.recipeId && !actions.cookId && (
                <SheetRow
                  label={t('Cook it now')}
                  onPress={() => {
                    const params = { id: actions.recipeId!, servings: String(actions.servings) };
                    closeActions(() => router.push({ pathname: '/recipe/[id]/cook', params }));
                  }}
                />
              )}
              <SheetRow
                label={actions.logged ? t('Mark as not eaten') : t('Mark as eaten')}
                onPress={() => {
                  closeActions();
                  setMealLogged(db, actions, !actions.logged);
                }}
              />
              <SheetRow label={t('Remove from Meals')} danger onPress={() => remove(actions)} />
            </View>
            <SecondaryButton label={t('Cancel')} onPress={() => closeActions()} />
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
        <Line style={[type.small, { fontSize: 13 }]}>{title}</Line>
        <Line style={[type.small, { fontSize: 13 }]}>
          {rich(
            t('*{eaten}* eaten · *{planned}* planned kcal', { eaten: fmt(eatenKcal), planned: fmt(plannedKcal) }),
            (s) => (
              <Line style={{ color: color.ink, fontFamily: font.medium }}>{s}</Line>
            ),
          )}
        </Line>
      </View>
    );
  }
  const R = 47;
  const C = 2 * Math.PI * R;
  const eFrac = Math.min(1, eatenKcal / goal);
  const pFrac = Math.min(1, (eatenKcal + plannedKcal) / goal);
  const left = goal - eatenKcal;
  const macroRows: [string, number, number][] = [
    [t('Protein'), sum(eaten, 'protein'), macros.protein],
    [t('Carbs'), sum(eaten, 'carbs'), macros.carbs],
    [t('Fat'), sum(eaten, 'fat'), macros.fat],
  ];
  return (
    <View style={styles.summary}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <View
          accessible
          accessibilityLabel={t('{eaten} kcal eaten and {planned} planned of {goal}', {
            eaten: fmt(eatenKcal),
            planned: fmt(plannedKcal),
            goal: fmt(goal),
          })}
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
            <Line style={{ fontFamily: font.display, fontSize: 26, lineHeight: 30, color: color.ink }}>
              {fmt(Math.abs(left))}
            </Line>
            <Text style={styles.ringLabel} numberOfLines={2}>
              {left >= 0 ? t('kcal left') : t('kcal over')}
            </Text>
          </View>
        </View>
        <View style={{ flex: 1, gap: 8 }}>
          <Line style={{ fontFamily: font.displayItalic, fontSize: 17, color: color.ink }}>{title}</Line>
          <Legend dot={color.mark} label={t('Eaten')} value={fmt(eatenKcal)} />
          <Legend dot="#D8B79A" label={t('Planned')} value={fmt(plannedKcal)} />
          <View style={[styles.legendRow, { paddingTop: 6, borderTopWidth: 1, borderTopColor: '#E2E1DC' }]}>
            <Line style={[type.small, { fontSize: 13 }]}>{t('Goal')}</Line>
            <Line style={styles.legendValue}>{fmt(goal)}</Line>
          </View>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {macroRows.map(([name, val, g], i) => (
          <View key={i} style={{ flex: 1, gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Line style={[type.small, { fontSize: 11 }]}>{name}</Line>
              <Line style={{ fontFamily: font.medium, fontSize: 11, color: color.ink }}>
                {t('{n}/{goal}g', { n: Math.round(val), goal: g })}
              </Line>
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
        <Line style={[type.small, { fontSize: 13 }]}>{label}</Line>
      </View>
      <Line style={styles.legendValue}>{value}</Line>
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
        accessibilityHint={t('Long press for more')}
        accessibilityActions={[{ name: 'longpress', label: t('More actions') }]}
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
          <Line style={styles.rowEyebrow}>
            {[
              t(SLOT_LABEL[meal.slot]),
              meal.cookId ? t('Leftovers') : '',
              meal.cookId && meal.cookDay ? date(parseDay(meal.cookDay), { weekday: 'short' }) : '',
              !meal.cookId && meal.laterMeals > 0 ? t('+{n} later', { n: meal.laterMeals }) : '',
              meal.kcal !== null ? t('{n} kcal', { n: Math.round(meal.kcal) }) : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </Line>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {meal.title}
          </Text>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: meal.logged }}
        accessibilityLabel={
          meal.logged
            ? t('Eaten: {title}. Tap to undo', { title: meal.title })
            : t('Log {title} as eaten', { title: meal.title })
        }
        onPress={onToggle}
        hitSlop={6}
        style={[styles.logBtn, meal.logged && { backgroundColor: color.tonal }]}
      >
        {meal.logged ? <Check size={14} color={color.onTonal} /> : <Line style={styles.logText}>{t('Log')}</Line>}
      </Pressable>
    </View>
  );
}

function EmptySlot({ slot, day }: { slot: MealSlot; day: string }) {
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={ADD_FROM_LIBRARY[slot]}
        onPress={() => router.push({ pathname: '/meals/add', params: { day, slot } })}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}
      >
        <View style={[styles.thumb, styles.thumbEmpty]}>
          <Plus size={16} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Line style={styles.rowEyebrow}>{t(SLOT_LABEL[slot])}</Line>
          <Line style={[type.link, { fontSize: 14 }]}>{t('Add from Library')}</Line>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={QUICK_ADD[slot]}
        hitSlop={8}
        onPress={() => router.push({ pathname: '/meals/quick', params: { day, slot } })}
      >
        <Line style={[type.small, { fontSize: 13 }]}>{t('Quick add')}</Line>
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
      <Line style={[type.bodyMedium, danger && { color: color.accent }]}>{label}</Line>
      {note ? <Line style={type.small}>{note}</Line> : null}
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
    lineHeight: 12,
    letterSpacing: 1,
    textTransform: 'uppercase',
    textAlign: 'center',
    // Inside the ring; longer words than the English go on two lines.
    maxWidth: 80,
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
  const { page: width } = useScreen();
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
      // Opened, closed or turned, the pages get another width: start again at the same week.
      key={width}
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
