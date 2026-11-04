import type { Ingredient } from './recipe';

const FRACTIONS: [number, string][] = [
  [0, ''],
  [1 / 4, '¼'],
  [1 / 3, '⅓'],
  [1 / 2, '½'],
  [2 / 3, '⅔'],
  [3 / 4, '¾'],
  [1, ''],
];

/**
 * Kitchen-friendly amount: whole numbers plus the nearest common fraction.
 * 1.5 → "1½", 0.333 → "⅓", 2 → "2". Amounts of 10 and more round to whole numbers.
 */
export function formatQuantity(x: number): string {
  if (!Number.isFinite(x) || x <= 0) return '0';
  if (x >= 10) return String(Math.round(x));
  const whole = Math.floor(x + 1e-9);
  const rest = x - whole;
  let best = FRACTIONS[0];
  for (const f of FRACTIONS) if (Math.abs(f[0] - rest) < Math.abs(best[0] - rest)) best = f;
  const w = best[0] === 1 ? whole + 1 : whole;
  const text = (w ? String(w) : '') + best[1];
  // Rounded away entirely (e.g. 0.1): show the smallest fraction rather than nothing.
  return text || '¼';
}

/** Amount text for an ingredient at the given servings, e.g. "1½ cup". */
export function ingredientAmount(ing: Ingredient, baseServings: number, servings: number): string {
  if (ing.quantity === null) return ing.unit;
  const q = formatQuantity((ing.quantity * servings) / baseServings);
  return ing.unit ? `${q} ${ing.unit}` : q;
}
