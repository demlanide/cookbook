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
};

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
