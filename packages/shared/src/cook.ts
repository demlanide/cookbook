import type { Ingredient } from './recipe';

/** Words that describe an ingredient without telling which one it is. */
const SKIP = new Set([
  'fresh',
  'large',
  'small',
  'medium',
  'chopped',
  'sliced',
  'diced',
  'minced',
  'grated',
  'ground',
  'toasted',
  'dried',
  'frozen',
  'raw',
  'cooked',
  'whole',
  'boneless',
  'skinless',
  'extra',
  'virgin',
  'light',
  'dark',
  'low',
  'fat',
  'sodium',
  'unsalted',
  'salted',
  'plain',
  'organic',
  'ripe',
  'thinly',
  'finely',
  'roughly',
  'and',
  'or',
  'of',
  'for',
  'the',
  'a',
  'to',
  'taste',
  'optional',
  'about',
  'cup',
  'cups',
]);

/** Words shared by many ingredients; matching only on these would pull in the wrong ones. */
const GENERIC = new Set([
  'sauce',
  'oil',
  'powder',
  'paste',
  'juice',
  'water',
  'seeds',
  'seed',
  'leaves',
  'leaf',
  'flakes',
  'stock',
  'broth',
  'cheese',
  'milk',
  'cream',
  'vinegar',
  'sugar',
  'flour',
  'butter',
  'pepper',
  'salt',
  'fillet',
  'fillets',
]);

const singular = (w: string) =>
  w
    .replace(/(ies)$/, 'y')
    .replace(/(oes|ses|xes)$/, (m) => m.slice(0, -2))
    .replace(/s$/, '');

function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9а-яё]+/i)
    .filter(Boolean);
}

/**
 * Ingredients a step mentions, for the "You'll need" chips in cook mode.
 * "Whisk gochujang, honey and soy sauce" → Gochujang, Honey, Soy sauce, but not Fish sauce.
 */
export function ingredientsInStep(step: string, ingredients: Ingredient[]): Ingredient[] {
  const inStep = new Set(words(step).map(singular));
  return ingredients.filter((ing) => {
    const name = ing.name.split(',')[0];
    const key = words(name)
      .filter((w) => w.length > 2 && !SKIP.has(w))
      .map(singular);
    const distinctive = key.filter((w) => !GENERIC.has(w));
    // Distinctive words are enough on their own; generic ones only count all together.
    if (distinctive.length) return distinctive.some((w) => inStep.has(w));
    return key.length > 0 && key.every((w) => inStep.has(w));
  });
}

/** "14:12" or "1:02:05". */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
