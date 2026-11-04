/**
 * Shows amounts in the cook's units. Spoons are the same everywhere and stay as they are;
 * weights, cups and liquids, and oven temperatures are converted.
 */

export type UnitSystem = 'metric' | 'us';

type Amount = { quantity: number; unit: string };

const norm = (u: string) => u.trim().toLowerCase().replace(/\.$/, '');

const MASS_G: Record<string, number> = {
  g: 1,
  gr: 1,
  gram: 1,
  grams: 1,
  kg: 1000,
  kilogram: 1000,
  kilograms: 1000,
  oz: 28.35,
  ounce: 28.35,
  ounces: 28.35,
  lb: 453.6,
  lbs: 453.6,
  pound: 453.6,
  pounds: 453.6,
};
const VOLUME_ML: Record<string, number> = {
  ml: 1,
  milliliter: 1,
  milliliters: 1,
  millilitre: 1,
  millilitres: 1,
  l: 1000,
  liter: 1000,
  liters: 1000,
  litre: 1000,
  litres: 1000,
  cup: 236.6,
  cups: 236.6,
  'fl oz': 29.57,
  'fluid ounce': 29.57,
  'fluid ounces': 29.57,
};
const US_UNITS = new Set([
  'oz',
  'ounce',
  'ounces',
  'lb',
  'lbs',
  'pound',
  'pounds',
  'cup',
  'cups',
  'fl oz',
  'fluid ounce',
  'fluid ounces',
]);
const METRIC_UNITS = new Set([
  'g',
  'gr',
  'gram',
  'grams',
  'kg',
  'kilogram',
  'kilograms',
  'ml',
  'milliliter',
  'milliliters',
  'millilitre',
  'millilitres',
  'l',
  'liter',
  'liters',
  'litre',
  'litres',
]);

/** Rounds metric amounts the way a cook would weigh them: 5 g steps up to 100, then 10 g. */
function roundMetric(x: number): number {
  if (x < 10) return Math.round(x * 2) / 2;
  if (x < 100) return Math.round(x / 5) * 5;
  return Math.round(x / 10) * 10;
}

export function convertAmount(a: Amount, system: UnitSystem): Amount {
  const u = norm(a.unit);
  if (system === 'metric' && US_UNITS.has(u)) {
    if (u in MASS_G) {
      const g = a.quantity * MASS_G[u];
      return g >= 1000 ? { quantity: Math.round(g / 100) / 10, unit: 'kg' } : { quantity: roundMetric(g), unit: 'g' };
    }
    const ml = a.quantity * VOLUME_ML[u];
    return ml >= 1000 ? { quantity: Math.round(ml / 100) / 10, unit: 'l' } : { quantity: roundMetric(ml), unit: 'ml' };
  }
  if (system === 'us' && METRIC_UNITS.has(u)) {
    if (u in MASS_G) {
      const oz = (a.quantity * MASS_G[u]) / 28.35;
      return oz >= 16 ? { quantity: oz / 16, unit: 'lb' } : { quantity: oz, unit: 'oz' };
    }
    const ml = a.quantity * VOLUME_ML[u];
    if (ml < 15) return { quantity: ml / 4.93, unit: 'tsp' };
    if (ml < 60) return { quantity: ml / 14.79, unit: 'tbsp' };
    return { quantity: ml / 236.6, unit: 'cup' };
  }
  return a;
}

/** "Bake at 200°C" → "Bake at 400°F" and back, rounded to oven steps. */
export function convertTemperatures(text: string, system: UnitSystem): string {
  if (system === 'us') {
    return text.replace(/(\d{2,3})\s*°\s*C\b/g, (_, c: string) => {
      const f = (Number(c) * 9) / 5 + 32;
      // Oven dials go in 25° steps; low temperatures stay precise.
      return `${f >= 250 ? Math.round(f / 25) * 25 : Math.round(f / 5) * 5}°F`;
    });
  }
  return text.replace(/(\d{3})\s*°\s*F\b/g, (_, f: string) => `${Math.round(((Number(f) - 32) * 5) / 9 / 10) * 10}°C`);
}
