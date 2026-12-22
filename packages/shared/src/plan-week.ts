import { parseDay, type MealSlot } from './week';

/** The meals "Plan my week" fills. Snacks are logged, not planned. */
export const PLAN_SLOTS = ['breakfast', 'lunch', 'dinner'] as const satisfies readonly MealSlot[];
export type PlanSlot = (typeof PLAN_SLOTS)[number];

// ---------- What meal a recipe is for ----------

/** Savory things that share a word with something sweet or with a side. */
const SAVORY_PIE = /\b(shepherd|cottage|pot|meat|fish|chicken|beef)\S*( \w+)? pies?\b/;
const SAVORY_CAKE = /\b(crab|fish|salmon|rice|potato|corn) cakes?\b/;
const SAVORY_LOAF = /\b(meat ?loaf|(lentil|turkey|nut)( \w+)? loaf)\b/;

const DRINK =
  /\b(margarita|cocktails?|mocktails?|martini|spritz|sangria|mojito|latte|lemonade|juice|punch|eggnog|hot chocolate|(iced|cold brew) coffee|tea)$/;
/** Parts of a meal and sides: never a meal by themselves. */
const PART =
  /\b(sauce|gravy|dressing|vinaigrette|marinade|pesto|salsa|aioli|chutney|jam|butter|syrup|frosting|icing|filling|glaze|seasoning|crust|dough|broth|stock|stuffing|bread|focaccia|baguette|sourdough|naan|biscuits?|(dinner|pretzel|bread) rolls|loaf|asparagus)$/;
const SIDE =
  /\b((mashed|roast(ed)?|scalloped|duchess|baked|crispy) potato(es)?|potato bake|(green bean|sweet potato) casserole|coleslaw|cornbread)\b/;
const SWEET =
  /\b(cookies?|cakes?|cupcakes?|cheesecakes?|brownies?|blondies?|pies?|tarts?|donuts?|doughnuts?|(cinnamon|sticky|sweet|filled) rolls?|(honey|cream|sweet) buns?|snickerdoodles?|mochi|flan|kulfi|sago|ice cream|gelato|sorbet|puddings?|mousse|caramels?|fudge|truffles?|candy|danish|strudels?|tres leches|tiramisu|oreos?|s'mores|crisp|cobbler|crumble|macarons?|meringues?|baklava|slice|fruit pizza|(banana|zucchini|pumpkin|milk) bread|lady boo fingers)\b/;
const NIBBLE =
  /\b(dips?|hummus|guacamole|nachos|poppers?|cheese ball|cheez its|crackers|chips|popcorn|fritters|wings|bites|bars?|balls|trail mix|bitterballen|stuffed mushrooms|granola)\b/;
const BREAKFAST =
  /\b(breakfast|brunch|oats?|oatmeal|porridge|congee|granola|muesli|smoothies?|pancakes?|waffles?(?! fries)|french toast|frittata|omelett?e?s?|shakshuka|scrambled|(fried|poached|baked) eggs|egg (muffins|bites|cups)|egg muffins|mcgriddle|chia pudding|yogurt bowls?|smoothie bowls?|muffins?|bagels?|hash browns?|crepes?|acai)\b/;
const LIGHT = /\b(salads?|sandwich(es)?|sandos?|subs?|wraps?|toasts?|gazpacho|quesadillas?|panini|melts?|bagels?)\b/;
const HEARTY =
  /\b(turkey|roast(ed)?|brais\w*|steaks?|shanks?|short ?ribs?|ribs|brisket|lasagn\w*|chops|casserole|pot roast|bourguignon|crockpot|slow cooker)\b/;

/**
 * Which meals a recipe suits, from its name and calories: "Birria Tacos" → lunch and dinner,
 * "Cranberry Sauce" → none. A guess with no AI in it, so it leans on leaving doubtful dishes out.
 */
export function mealTypesOf(title: string, kcal: number | null = null): MealSlot[] {
  const full = title
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\s*\([^)]*\)/g, '')
    .trim();
  // "Mashed Potatoes with Béchamel" is mashed potatoes; what comes after "with" is on the side.
  const dish = full.split(/\s+(?:with|in)\s+|:\s*/)[0];
  const head = dish.split(/\s+(?:and|&)\s+/)[0];

  // Several dishes in one post can't be planned as one.
  if (/\b(menu|hacks)\b/.test(full)) return [];
  if (/\bbreakfast\b/.test(full)) return ['breakfast'];
  if (DRINK.test(dish) || DRINK.test(head)) return [];
  if (/\begg muffins\b|\bchia pudding\b/.test(full)) return ['breakfast'];
  const savory = SAVORY_PIE.test(dish) || SAVORY_CAKE.test(dish) || SAVORY_LOAF.test(dish);
  if (!savory) {
    if (/\b(crust|frosting|filling|icing)\b/.test(head)) return [];
    if (SWEET.test(dish)) return ['snack'];
    if (PART.test(dish) || SIDE.test(head)) return [];
    if (/\bfrittata\b|\bshakshuka\b/.test(dish)) return ['breakfast', 'lunch'];
    if (BREAKFAST.test(dish)) return /smoothie|granola|muffin/.test(dish) ? ['breakfast', 'snack'] : ['breakfast'];
    if (NIBBLE.test(dish)) return ['snack'];
  }
  // Too small to be lunch or dinner by itself.
  if (kcal !== null && kcal < 250) return ['snack'];
  if (LIGHT.test(dish)) return ['lunch'];
  if (HEARTY.test(dish)) return ['dinner'];
  return ['lunch', 'dinner'];
}

// ---------- Filling the week ----------

export type WeekCandidate = { key: string; title: string; kcal: number | null; minutes?: number | null };

/** Longest cooking suggested Monday to Friday, in minutes. */
const WEEKDAY_MINUTES = 60;

/** How a day's calories split across planned meals; the rest is snacks. */
const SHARE: Record<PlanSlot, number> = { breakfast: 0.25, lunch: 0.35, dinner: 0.4 };

const MAIN: [string, RegExp][] = [
  ['poultry', /\b(chicken|turkey|duck|wings)\b/],
  ['beef', /\b(beef|steaks?|brisket|burgers?|short ?ribs?|birria|lamb|meatballs?)\b/],
  ['pork', /\b(pork|sausage|bacon|ham|chorizo|char siu|carnitas)\b/],
  ['fish', /\b(salmon|shrimp|prawns?|fish|tuna|cod|scallops?|mussels|crab|snapper|catfish)\b/],
  ['pasta', /\b(pasta|spaghetti|lasagn\w*|gnocchi|ravioli|orzo|mac)\b/],
];
const mainOf = (title: string) => MAIN.find(([, re]) => re.test(title.toLowerCase()))?.[0] ?? null;

/** Weekday evenings are short; at the weekend anything goes. */
export const fitsDay = (c: WeekCandidate, day: string) =>
  [0, 6].includes(parseDay(day).getDay()) || (c.minutes ?? 0) <= WEEKDAY_MINUTES;

export const cellKey = (day: string, slot: PlanSlot) => `${day}|${slot}`;

/**
 * A recipe for every day and meal, best candidates first. Doesn't repeat a recipe while there are
 * others, keeps two chicken dinners from landing back to back, and passes over dishes far above
 * the meal's share of `kcalGoal`, and dishes over an hour on weekdays. With `repeat` off, cells there is nothing left for stay out.
 *
 * Dinners are chosen first and every meal is always filled, so turning breakfast on or off never
 * reshuffles the dinners already on screen.
 */
export function fillWeek<T extends WeekCandidate>(opts: {
  days: string[];
  candidates: Record<PlanSlot, T[]>;
  kcalGoal?: number | null;
  repeat?: boolean;
}): Record<string, T> {
  const out: Record<string, T> = {};
  const used = new Set<string>();
  for (const slot of ['dinner', 'lunch', 'breakfast'] as const) {
    const pool = opts.candidates[slot];
    const cap = opts.kcalGoal ? opts.kcalGoal * SHARE[slot] * 1.25 : Infinity;
    let previous: T | null = null;
    let turn = 0;
    for (const day of opts.days) {
      const free = pool.filter((c) => !used.has(c.key));
      const light = free.filter((c) => (c.kcal ?? 0) <= cap);
      const quick = light.filter((c) => fitsDay(c, day));
      const last: string | null = previous && mainOf(previous.title);
      const pick: T | undefined =
        // Look a few places down for variety, not to the bottom of the list.
        quick.slice(0, 8).find((c) => !last || mainOf(c.title) !== last) ??
        quick[0] ??
        light[0] ??
        free[0] ??
        (opts.repeat && pool.length ? pool[turn++ % pool.length] : undefined);
      if (!pick) continue;
      used.add(pick.key);
      out[cellKey(day, slot)] = pick;
      previous = pick;
    }
  }
  return out;
}

/** The next candidate after `current` that isn't in the week yet; null when there is none. */
export function nextCandidate<T extends WeekCandidate>(pool: T[], current: string | null, used: Set<string>): T | null {
  const at = pool.findIndex((c) => c.key === current);
  for (let i = 1; i <= pool.length; i++) {
    const c = pool[(at + i) % pool.length];
    if (c.key !== current && !used.has(c.key)) return c;
  }
  return null;
}

/** The same order every time for a given seed; seed 0 leaves the list as it is. */
export function shuffled<T>(list: T[], seed: number): T[] {
  if (!seed) return list;
  const out = [...list];
  let s = (seed * 2654435761) >>> 0;
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
