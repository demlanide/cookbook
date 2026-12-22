import type { SQLiteDatabase } from 'expo-sqlite';
import type { Widget } from 'expo-widgets';
import { Platform } from 'react-native';

import { MEAL_SLOTS, SLOT_LABEL, dayKey, parseDay } from '@dinnershelf/shared';

import { getGroceryList, setItemChecked } from '@/db/groceries';
import { listMeals, type MealEntry } from '@/db/meals';
import { listRecipes } from '@/db/repo';
import { getSettings, setWater } from '@/db/settings';
import type { CaloriesProps } from '@/widgets/calories-widget';
import type { GroceriesProps } from '@/widgets/groceries-widget';
import type { RecentProps } from '@/widgets/recent-widget';
import type { TodayProps } from '@/widgets/today-widget';
import type { TonightProps } from '@/widgets/tonight-widget';
import type { WaterProps } from '@/widgets/water-widget';

type Widgets = {
  calories: Widget<CaloriesProps>;
  water: Widget<WaterProps>;
  tonight: Widget<TonightProps>;
  today: Widget<TodayProps>;
  recent: Widget<RecentProps>;
  groceries: Widget<GroceriesProps>;
};

let cached: Widgets | null | undefined;

/**
 * The home screen widgets, iOS only. Elsewhere the modules aren't even loaded: their top level
 * talks to the native widget module, and Metro reports a failed module load as fatal.
 */
function widgets(): Widgets | null {
  if (cached !== undefined) return cached;
  if (Platform.OS !== 'ios') return (cached = null);
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    cached = {
      calories: require('@/widgets/calories-widget').default,
      water: require('@/widgets/water-widget').default,
      tonight: require('@/widgets/tonight-widget').default,
      today: require('@/widgets/today-widget').default,
      recent: require('@/widgets/recent-widget').default,
      groceries: require('@/widgets/groceries-widget').default,
    };
    // The Log a meal widget has nothing to update, but its module registers it.
    require('@/widgets/log-meal-widget');
    /* eslint-enable @typescript-eslint/no-require-imports */
  } catch {
    cached = null;
  }
  return cached;
}

const GROCERY_ROWS = 10;

function nextMidnight(from: Date) {
  const d = new Date(from);
  d.setHours(24, 0, 0, 0);
  return d;
}

const eatenKcal = (meals: MealEntry[]) => meals.filter((m) => m.logged).reduce((s, m) => s + (m.kcal ?? 0), 0);

function todayProps(day: string, meals: MealEntry[], goal: number, tracking: boolean): TodayProps {
  return {
    day,
    weekday: parseDay(day).toLocaleDateString('en-US', { weekday: 'long' }),
    eaten: eatenKcal(meals),
    goal,
    tracking,
    meals: MEAL_SLOTS.map((slot) => {
      const inSlot = meals.filter((m) => m.slot === slot);
      const shown = inSlot.find((m) => m.logged) ?? inSlot[0];
      return {
        slot: SLOT_LABEL[slot],
        name: shown ? (inSlot.length > 1 ? `${shown.title} +${inSlot.length - 1}` : shown.title) : '',
        kcal: inSlot.reduce((s, m) => s + (m.kcal ?? 0), 0),
        eaten: inSlot.length > 0 && inSlot.every((m) => m.logged),
      };
    }),
  };
}

function tonightProps(meals: MealEntry[]): TonightProps {
  const dinners = meals.filter((m) => m.slot === 'dinner' && m.recipeId);
  const d = dinners.find((m) => !m.logged) ?? dinners[0];
  return d
    ? {
        title: d.title,
        recipeId: d.recipeId ?? '',
        minutes: 0,
        kcal: d.kcal ?? 0,
        tone: d.tone ?? '#C98F6B',
        image: '',
      }
    : { title: '', recipeId: '', minutes: 0, kcal: 0, tone: '#C98F6B', image: '' };
}

/**
 * Puts the library's current numbers on every widget. Day-bound ones also get tomorrow's entry
 * at midnight, so they turn over on their own with the app closed.
 */
export async function refreshWidgets(db: SQLiteDatabase) {
  const w = widgets();
  if (!w) return;
  const now = new Date();
  const midnight = nextMidnight(now);
  const today = dayKey(now);
  const tomorrow = dayKey(midnight);
  const [settings, meals, recipes] = await Promise.all([
    getSettings(db),
    listMeals(db, today, tomorrow),
    listRecipes(db),
  ]);
  const todays = meals.filter((m) => m.day === today);
  const tomorrows = meals.filter((m) => m.day === tomorrow);
  const goal = settings.kcalGoal;
  const tracking = settings.tracking;
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const recent = recipes.slice(0, 3);
  const tonight = [tonightProps(todays), tonightProps(tomorrows)];
  // Loaded here, past the iOS check above: it pulls in the native widget module.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { widgetThumbs } = require('@/lib/widget-images') as typeof import('@/lib/widget-images');
  const thumbs = await widgetThumbs(
    [...recent, ...tonight.map((t) => byId.get(t.recipeId))].map((r) => r?.imageUri ?? null),
  );
  const withRecipe = (t: TonightProps): TonightProps => {
    const r = byId.get(t.recipeId);
    return { ...t, minutes: r?.totalMinutes ?? 0, image: thumbs.get(r?.imageUri ?? '') ?? '' };
  };

  w.calories.updateTimeline([
    { date: now, props: { day: today, eaten: eatenKcal(todays), goal, tracking } },
    { date: midnight, props: { day: tomorrow, eaten: eatenKcal(tomorrows), goal, tracking } },
  ]);
  w.water.updateTimeline([
    { date: now, props: { day: today, glasses: settings.water[today] ?? 0, goal: settings.waterGoal, pending: 0 } },
    { date: midnight, props: { day: tomorrow, glasses: 0, goal: settings.waterGoal, pending: 0 } },
  ]);
  w.today.updateTimeline([
    { date: now, props: todayProps(today, todays, goal, tracking) },
    { date: midnight, props: todayProps(tomorrow, tomorrows, goal, tracking) },
  ]);
  w.tonight.updateTimeline([
    { date: now, props: withRecipe(tonight[0]) },
    { date: midnight, props: withRecipe(tonight[1]) },
  ]);
  w.recent.updateSnapshot({
    total: recipes.length,
    recipes: recent.map((r) => ({
      id: r.id,
      name: r.title,
      image: thumbs.get(r.imageUri ?? '') ?? '',
      tone: r.tone,
    })),
  });
  const list = await getGroceryList(db, settings.staples);
  const open = list.items.filter((i) => !i.checked);
  const rows = [...open, ...list.items.filter((i) => i.checked)].slice(0, GROCERY_ROWS);
  w.groceries.updateSnapshot({
    items: rows.map((i) => ({ id: i.id, name: i.name, qty: i.qty, checked: i.checked })),
    left: open.length,
    changed: [],
  });
}

/** The props a widget shows right now: its latest timeline entry that has started. */
async function current<T extends object>(widget: Widget<T>): Promise<T | null> {
  const entries = await widget.getTimeline().catch(() => []);
  const now = Date.now();
  const started = entries.filter((e) => new Date(e.date).getTime() <= now);
  return started.length ? started[started.length - 1].props : null;
}

/**
 * Copies what was done on the widgets while the app was closed (water glasses, grocery ticks) into
 * the library. Run before refreshWidgets, which then clears them from the widgets.
 */
export async function collectWidgetTaps(db: SQLiteDatabase) {
  const w = widgets();
  if (!w) return;
  // Every day's entry, not just the one showing: glasses tapped last night sit on yesterday's.
  for (const { props } of await w.water.getTimeline().catch(() => [])) {
    if (!props.day || !(props.pending > 0)) continue;
    const settings = await getSettings(db);
    await setWater(db, props.day, (settings.water[props.day] ?? 0) + props.pending);
  }
  const groceries = await current(w.groceries);
  if (groceries?.changed.length) {
    const settings = await getSettings(db);
    const list = await getGroceryList(db, settings.staples);
    for (const id of groceries.changed) {
      const shown = groceries.items.find((i) => i.id === id);
      const item = list.items.find((i) => i.id === id);
      if (shown && item && item.checked !== shown.checked) await setItemChecked(db, item, shown.checked);
    }
  }
}
