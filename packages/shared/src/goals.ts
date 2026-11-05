/** Daily calorie and macro goals. Estimates for a recipe app, not medical advice. */

export type Sex = 'female' | 'male' | 'unspecified';
export type Activity = 'low' | 'light' | 'moderate' | 'high';
export type GoalKind = 'lose' | 'maintain' | 'gain';

export type BodyStats = {
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
  activity: Activity;
  goal: GoalKind;
};

const ACTIVITY_FACTOR: Record<Activity, number> = { low: 1.2, light: 1.375, moderate: 1.55, high: 1.725 };
const GOAL_ADJUST: Record<GoalKind, number> = { lose: -400, maintain: 0, gain: 300 };
// Mifflin–St Jeor constant by sex; the midpoint when not given.
const SEX_ADJUST: Record<Sex, number> = { female: -161, male: 5, unspecified: -78 };

export const MIN_KCAL_GOAL = 1200;
export const MAX_KCAL_GOAL = 4000;

/** Mifflin–St Jeor resting energy × activity, adjusted for the goal, rounded to 50 kcal. */
export function dailyCalories(s: BodyStats): number {
  const bmr = 10 * s.weightKg + 6.25 * s.heightCm - 5 * s.age + SEX_ADJUST[s.sex];
  const kcal = bmr * ACTIVITY_FACTOR[s.activity] + GOAL_ADJUST[s.goal];
  return clampGoal(Math.round(kcal / 50) * 50);
}

export function clampGoal(kcal: number): number {
  return Math.min(MAX_KCAL_GOAL, Math.max(MIN_KCAL_GOAL, kcal));
}

export type MacroSplit = 'balanced' | 'high_protein' | 'low_carb';

export const MACRO_SPLIT_LABEL: Record<MacroSplit, string> = {
  balanced: 'Balanced',
  high_protein: 'High protein',
  low_carb: 'Low carb',
};

// Share of calories from protein, carbs, fat.
const SPLITS: Record<MacroSplit, [number, number, number]> = {
  balanced: [0.27, 0.42, 0.31],
  high_protein: [0.35, 0.35, 0.3],
  low_carb: [0.3, 0.2, 0.5],
};

/** Grams per day: 4 kcal per gram of protein and carbs, 9 per gram of fat. */
export function macroGoals(kcal: number, split: MacroSplit): { protein: number; carbs: number; fat: number } {
  const [p, c, f] = SPLITS[split];
  return { protein: Math.round((kcal * p) / 4), carbs: Math.round((kcal * c) / 4), fat: Math.round((kcal * f) / 9) };
}

/** One food or drink in a quick-add estimate. */
export type FoodItem = { name: string; portion: string; kcal: number; protein: number; carbs: number; fat: number };

/** What the server reads from "2 eggs and toast" or a photo of a plate. */
export type FoodEstimate = { title: string; items: FoodItem[] };

export function foodTotals(items: FoodItem[]): { kcal: number; protein: number; carbs: number; fat: number } {
  return items.reduce(
    (t, i) => ({ kcal: t.kcal + i.kcal, protein: t.protein + i.protein, carbs: t.carbs + i.carbs, fat: t.fat + i.fat }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 },
  );
}

/** Water is counted in glasses of this size. */
export const WATER_GLASS_ML = 250;
