import { z } from 'zod';

import type { Product, ProductResult } from '@dinnershelf/shared';

import { config } from './config';

/**
 * Packaged food by barcode, from Open Food Facts (open data, ODbL; the app names it as the source).
 * Asked from here, so nothing about the person reaches them: only the number on the pack.
 */

const FIELDS =
  'product_name,product_name_en,brands,product_quantity,product_quantity_unit,serving_quantity,serving_quantity_unit,nutriments';

/** Numbers come as numbers or as text; an empty one is unknown, not zero. */
const num = z
  .preprocess((v) => (typeof v === 'string' && v.trim() ? Number(v) : v), z.number().finite().nonnegative())
  .optional()
  .catch(undefined);
const Answer = z.object({
  product: z
    .object({
      product_name: z.string().optional().catch(undefined),
      product_name_en: z.string().optional().catch(undefined),
      brands: z.string().optional().catch(undefined),
      product_quantity: num,
      product_quantity_unit: z.string().optional().catch(undefined),
      serving_quantity: num,
      serving_quantity_unit: z.string().optional().catch(undefined),
      nutriments: z
        .object({
          'energy-kcal_100g': num,
          energy_100g: num,
          proteins_100g: num,
          carbohydrates_100g: num,
          fat_100g: num,
        })
        .optional()
        .catch(undefined),
    })
    .optional(),
});

/** People fill the database in by hand: more than pure fat has, or 100 g in 100 g, is a typing mistake. */
const within = (n: number | undefined, max: number) => (n !== undefined && n <= max ? n : undefined);

export function readProduct(code: string, json: unknown): ProductResult {
  const p = Answer.safeParse(json).data?.product;
  const name = (p?.product_name_en || p?.product_name)?.trim().slice(0, 120);
  if (!p || !name) return { ok: false, error: 'not_found' };
  const n = p.nutriments ?? {};
  const kcal = within(n['energy-kcal_100g'] ?? (n.energy_100g === undefined ? undefined : n.energy_100g / 4.184), 905);
  if (kcal === undefined) return { ok: false, error: 'no_nutrition', name };
  const unit = [p.serving_quantity_unit, p.product_quantity_unit].includes('ml') ? 'ml' : 'g';
  const product: Product = {
    code,
    name,
    brand: p.brands?.split(',')[0].trim().slice(0, 60) || null,
    unit,
    per100: {
      kcal,
      protein: within(n.proteins_100g, 100) ?? 0,
      carbs: within(n.carbohydrates_100g, 100) ?? 0,
      fat: within(n.fat_100g, 100) ?? 0,
    },
    serving: within(p.serving_quantity, 2000) || null,
    pack: within(p.product_quantity, 10_000) || null,
  };
  return { ok: true, product };
}

/** Answers already given: the same packs are scanned again and again. */
const kept = new Map<string, { at: number; result: ProductResult }>();
const KEEP_MS = 24 * 60 * 60_000;
const KEEP_MAX = 5_000;

export async function findProduct(code: string, get: typeof fetch = fetch): Promise<ProductResult> {
  const known = kept.get(code);
  if (known && Date.now() - known.at < KEEP_MS) return known.result;
  const res = await get(`https://world.openfoodfacts.org/api/v2/product/${code}?fields=${FIELDS}`, {
    headers: { 'user-agent': config.productsUserAgent },
    signal: AbortSignal.timeout(10_000),
  });
  // They answer 404 for a code they don't have.
  if (!res.ok && res.status !== 404) throw new Error(`Open Food Facts answered ${res.status}`);
  const result =
    res.status === 404 ? ({ ok: false, error: 'not_found' } as const) : readProduct(code, await res.json());
  if (kept.size >= KEEP_MAX) kept.delete(kept.keys().next().value!);
  kept.set(code, { at: Date.now(), result });
  return result;
}
