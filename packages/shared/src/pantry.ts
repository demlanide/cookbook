/**
 * "Use what I have": matching the ingredients someone has at home against recipes, for the
 * Library (on the phone) and Discover (on the server) alike.
 */

/** Lower case, no accents, single spaces: "Crème Fraîche " → "creme fraiche". */
export function norm(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Everyone has these; they never decide what you can cook. */
const STAPLES = new Set([
  'salt',
  'pepper',
  'black pepper',
  'salt and pepper',
  'kosher salt',
  'sea salt',
  'water',
  'oil',
  'olive oil',
  'vegetable oil',
  'neutral oil',
  'cooking spray',
  'sugar',
  'ice',
]);

/** "Garlic, minced (optional)" → "garlic". */
export function ingredientCore(name: string): string {
  return norm(name.replace(/\(.*?\)/g, '').split(',')[0]);
}

/** An ingredient as a recipe has it; `en` is its English name in a recipe written in another language. */
export type Food = { name: string; en?: string };

export function isPantryStaple(food: Food): boolean {
  return STAPLES.has(ingredientCore(food.en ?? food.name));
}

/** To be shown: "Grüne Bohnen, geputzt (frisch)" → "Grüne Bohnen", its accents kept. */
export function foodLabel(name: string): string {
  return name
    .replace(/\(.*?\)/g, '')
    .split(/[,、，]/)[0]
    .replace(/\s+/g, ' ')
    .trim();
}

/** "eggs" → "egg", "tomatoes" → "tomato", so singular and plural meet. */
const stem = (w: string) => w.replace(/(oes|es|s)$/, (m) => (m === 'oes' ? 'o' : ''));

/**
 * Whether an ingredient is something the person has: "lemon" matches "Lemons, juiced" and
 * "Lemon zest", "egg" matches "Eggs", but "pea" doesn't match "Chickpeas".
 */
export function hasIngredient(name: string, have: string): boolean {
  const h = norm(have);
  if (!h) return false;
  const n = norm(name);
  if (h.includes(' ')) return n.includes(h);
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(h)) return n.includes(h);
  const want = stem(h);
  return n.split(/[\s,.;:()/&+'’"*-]+/).some((w) => w && stem(w) === want);
}

export type PantryMatch = { have: number; total: number; missing: string[] };

/** How much of a recipe's ingredients someone has; null when none of them. Staples don't count. */
export function matchIngredients(foods: Food[], have: string[]): PantryMatch | null {
  const needed = foods.filter((f) => !isPantryStaple(f));
  if (needed.length === 0 || have.length === 0) return null;
  const missing: string[] = [];
  let n = 0;
  for (const { name } of needed) {
    if (have.some((h) => hasIngredient(name, h))) n++;
    else missing.push(foodLabel(name));
  }
  return n > 0 ? { have: n, total: needed.length, missing } : null;
}

/** Closest to complete first, then fewest missing. */
export function byCompleteness(a: PantryMatch, b: PantryMatch): number {
  return b.have / b.total - a.have / a.total || a.missing.length - b.missing.length;
}

/** Words that say how a food is prepared or bought, not what it is. */
const DESCRIPTORS = new Set(
  (
    'fresh dried dry frozen canned raw cooked toasted roasted smoked ground minced chopped diced sliced grated ' +
    'shredded crushed large small medium whole boneless skinless extra virgin wild baby black white red green ' +
    'yellow light dark low fat reduced sodium unsalted salted plain organic ripe hot cold warm sweet'
  ).split(' '),
);
/** The part of a food a recipe names: "chicken thighs" is chicken to someone looking in the fridge. */
const PARTS = new Set(
  'thigh thighs breast breasts fillet fillets filet filets juice zest leaves leaf cloves clove seeds stalks florets wedges'.split(
    ' ',
  ),
);

/** "Wild salmon filets" → "salmon", "black sesame seeds" → "sesame", "soy sauce" → "soy sauce". */
export function chipName(name: string): string {
  const words = ingredientCore(name.split(/\bor\b/)[0])
    .split(' ')
    .filter((w) => w && !DESCRIPTORS.has(w));
  const last = words.slice(-2);
  if (last.length === 2 && PARTS.has(last[1])) return last[0];
  return last.join(' ');
}

/**
 * Ingredients worth offering as one-tap chips: the ones these recipes use most.
 * Names are only shortened in English: elsewhere "aceite de oliva" would become "de oliva".
 */
export function commonIngredients(recipes: Food[][], limit = 10, english = true): string[] {
  const counts = new Map<string, number>();
  for (const foods of recipes) {
    const seen = new Set<string>();
    for (const food of foods) {
      const chip = english && !food.en ? chipName(food.name) : foodLabel(food.name);
      // One or two ideographs are a word; one or two letters are not.
      if (!chip || (chip.length < 3 && /^[\p{Script=Latin}\p{Script=Cyrillic}]/u.test(chip))) continue;
      if (STAPLES.has(chip) || isPantryStaple(food) || seen.has(chip)) continue;
      seen.add(chip);
      counts.set(chip, (counts.get(chip) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, n]) => n >= 2 || recipes.length < 6)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([w]) => w);
}
