import type { Ingredient } from './recipe';
import { convertAmount, type UnitSystem } from './units';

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

const METRIC = /^(g|kg|ml|l)$/;

/** Amount text for an ingredient at the given servings, e.g. "1½ cup", in the cook's units when given. */
export function ingredientAmount(ing: Ingredient, baseServings: number, servings: number, system?: UnitSystem): string {
  if (ing.quantity === null) return ing.unit;
  const scaled = (ing.quantity * servings) / baseServings;
  const a = system ? convertAmount({ quantity: scaled, unit: ing.unit }, system) : { quantity: scaled, unit: ing.unit };
  // Metric amounts read as decimals ("1.2 kg"), the rest as kitchen fractions ("1½ cups").
  const q =
    METRIC.test(a.unit) && a.quantity < 10 && system
      ? String(Math.round(a.quantity * 10) / 10)
      : formatQuantity(a.quantity);
  const amount = a.unit ? `${q} ${a.unit}` : q;
  return ing.estimated ? `≈ ${amount}` : amount;
}
