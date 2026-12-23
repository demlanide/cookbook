import type { FoodItem } from './goals';

/** Packaged food found by its barcode, with what its label says about 100 g or 100 ml. */
export type Product = {
  code: string;
  name: string;
  brand: string | null;
  unit: 'g' | 'ml';
  per100: { kcal: number; protein: number; carbs: number; fat: number };
  /** One serving as the label counts it, in `unit`. */
  serving: number | null;
  /** What the whole pack holds, in `unit`. */
  pack: number | null;
  /** `label`: added in Dinner Shelf from the pack itself. Otherwise it comes from Open Food Facts. */
  source?: 'label';
};

/** A nutrition label as printed: its numbers are for `per` of `unit`. */
export type ProductLabel = {
  name: string;
  brand: string | null;
  unit: 'g' | 'ml';
  per: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  serving: number | null;
  pack: number | null;
};

/** A label's numbers for 100 g or ml; null when they can't be right (100 g of pure fat is about 900 kcal). */
export function productFromLabel(code: string, l: ProductLabel): Product | null {
  const name = l.name.trim().slice(0, 120);
  if (!name || !(l.per > 0 && l.per <= 5000)) return null;
  const of = (n: number) => Math.round((n / l.per) * 1000) / 10;
  const per100 = { kcal: of(l.kcal), protein: of(l.protein), carbs: of(l.carbs), fat: of(l.fat) };
  const { kcal, protein, carbs, fat } = per100;
  if (![kcal, protein, carbs, fat].every((n) => Number.isFinite(n) && n >= 0)) return null;
  // Labels round: a 5 g serving of oil can come out a little over what is possible.
  if (kcal > 1000 || protein + carbs + fat > 125) return null;
  const size = (n: number | null, max: number) => (n && n > 0 && n <= max ? n : null);
  return {
    code,
    name,
    brand: l.brand?.trim().slice(0, 60) || null,
    unit: l.unit,
    per100,
    serving: size(l.serving, 2000) ?? (l.per === 100 ? null : l.per),
    pack: size(l.pack, 10_000),
    source: 'label',
  };
}

export type ProductResult =
  | { ok: true; product: Product }
  /** `no_nutrition`: the product is known, its calories aren't. */
  | { ok: false; error: 'not_found' | 'no_nutrition' | 'invalid' | 'failed' | 'limit'; name?: string };

/** The last digit of a UPC or EAN checks the others. */
function checks(digits: string): boolean {
  const sum = [...digits]
    .reverse()
    .slice(1)
    .reduce((n, d, i) => n + Number(d) * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === Number(digits.at(-1));
}

/** The short code on small American packs, written out in full. */
function expandUpcE(code: string): string {
  const [system, a, b, c, d, e, last, check] = code;
  const body =
    last <= '2'
      ? `${a}${b}${last}0000${c}${d}${e}`
      : last === '3'
        ? `${a}${b}${c}00000${d}${e}`
        : last === '4'
          ? `${a}${b}${c}${d}00000${e}`
          : `${a}${b}${c}${d}${e}0000${last}`;
  return `${system}${body}${check}`;
}

/** A product's barcode from what was scanned or typed; null when it isn't one, or was misread. */
export function productCode(text: string, type?: string): string | null {
  const digits = text.replace(/[\s-]/g, '');
  if (!/^(\d{8}|\d{12,14})$/.test(digits)) return null;
  const short = digits.length === 8 && /^[01]/.test(digits) ? expandUpcE(digits) : null;
  if (short && type === 'upc_e') return checks(short) ? short : null;
  if (checks(digits)) return digits;
  return short && checks(short) ? short : null;
}

/** An amount of a product, as a line of the food log. */
export function portionOf(p: Product, amount: number): FoodItem {
  const of = (per100: number) => Math.round((per100 * amount) / 100);
  const named = p.brand && !p.name.toLowerCase().includes(p.brand.toLowerCase());
  return {
    name: named ? `${p.brand} ${p.name}` : p.name,
    portion: `${Math.round(amount * 10) / 10} ${p.unit}`,
    kcal: of(p.per100.kcal),
    protein: of(p.per100.protein),
    carbs: of(p.per100.carbs),
    fat: of(p.per100.fat),
  };
}
