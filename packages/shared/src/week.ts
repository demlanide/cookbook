/** Meal planning works in local calendar days, stored as "YYYY-MM-DD". Weeks start on Monday. */

export const MEAL_SLOTS = ['breakfast', 'lunch', 'snack', 'dinner'] as const;
export type MealSlot = (typeof MEAL_SLOTS)[number];

export const SLOT_LABEL: Record<MealSlot, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  snack: 'Snack',
  dinner: 'Dinner',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function dayKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Local midnight of a "YYYY-MM-DD" key. */
export function parseDay(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(d: Date, n: number): Date {
  // Calendar arithmetic, so daylight-saving changes never skip or repeat a day.
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Monday of the week containing `d`. */
export function weekStart(d: Date): Date {
  const offset = (d.getDay() + 6) % 7;
  return addDays(d, -offset);
}

export function weekDays(start: Date): Date[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** "Nov 2 – 8", or "Oct 30 – Nov 5" across months. */
export function weekLabel(start: Date): string {
  const end = addDays(start, 6);
  const a = `${MONTHS[start.getMonth()]} ${start.getDate()}`;
  return start.getMonth() === end.getMonth()
    ? `${a} – ${end.getDate()}`
    : `${a} – ${MONTHS[end.getMonth()]} ${end.getDate()}`;
}

export function shortDow(d: Date): string {
  return DOW[d.getDay()];
}

/** "Tuesday, Nov 3", or "Today, Tuesday Nov 3". */
export function dayTitle(d: Date, today: Date = new Date()): string {
  const base = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return dayKey(d) === dayKey(today) ? `Today, ${DOW_LONG[d.getDay()]} ${base}` : `${DOW_LONG[d.getDay()]}, ${base}`;
}

export function longDow(d: Date): string {
  return DOW_LONG[d.getDay()];
}

/** "Tue Nov 3". */
export function shortDate(d: Date): string {
  return `${DOW[d.getDay()]} ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/** The meal you are most likely logging at this time of day. */
export function slotForTime(d: Date): MealSlot {
  const h = d.getHours() + d.getMinutes() / 60;
  if (h < 10.5) return 'breakfast';
  if (h < 15) return 'lunch';
  if (h < 17) return 'snack';
  return 'dinner';
}
