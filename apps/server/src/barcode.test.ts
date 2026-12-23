import { describe, expect, it, vi } from 'vitest';

import { createApp } from './app';
import { findProduct, readProduct } from './barcode';

const spread = {
  product: {
    product_name: 'Hazelnut spread',
    brands: 'Some Brand, Other',
    product_quantity: '400',
    product_quantity_unit: 'g',
    serving_quantity: 15,
    nutriments: { 'energy-kcal_100g': 539, proteins_100g: 6.3, carbohydrates_100g: 57.5, fat_100g: 30.9 },
  },
};

describe('reading a product', () => {
  it('keeps what the label says about 100 g', () => {
    expect(readProduct('3017620422003', spread)).toEqual({
      ok: true,
      product: {
        code: '3017620422003',
        name: 'Hazelnut spread',
        brand: 'Some Brand',
        unit: 'g',
        per100: { kcal: 539, protein: 6.3, carbs: 57.5, fat: 30.9 },
        serving: 15,
        pack: 400,
      },
    });
  });

  it('counts drinks in ml and calories from kJ', () => {
    const r = readProduct('1', {
      product: {
        product_name: 'Cola',
        serving_quantity: 330,
        serving_quantity_unit: 'ml',
        nutriments: { energy_100g: 184.1 },
      },
    });
    expect(r).toMatchObject({ ok: true, product: { unit: 'ml', serving: 330, pack: null, brand: null } });
    expect(r.ok && Math.round(r.product.per100.kcal)).toBe(44);
  });

  it('says when the calories are missing or make no sense', () => {
    const named = { product_name: 'Crackers' };
    expect(readProduct('1', { product: named })).toEqual({ ok: false, error: 'no_nutrition', name: 'Crackers' });
    expect(readProduct('1', { product: { ...named, nutriments: { 'energy-kcal_100g': 5390 } } })).toMatchObject({
      error: 'no_nutrition',
    });
    expect(readProduct('1', { product: { ...named, nutriments: { 'energy-kcal_100g': '' } } })).toMatchObject({
      ok: false,
    });
    expect(readProduct('1', { status: 0 })).toEqual({ ok: false, error: 'not_found' });
  });
});

describe('GET /food/barcode/:code', () => {
  it('finds a product without using up an AI use', async () => {
    const find = vi.fn(async (code: string) => readProduct(code, spread));
    const app = createApp({ findProduct: find });
    const get = (path: string) => app.request(path, { headers: { 'x-ds-device': 'device-1234567890' } });
    expect(await (await get('/food/barcode/3017620422003')).json()).toMatchObject({ ok: true });
    expect(await (await get('/food/barcode/123')).json()).toEqual({ ok: false, error: 'invalid' });
    expect(find).toHaveBeenCalledTimes(1);
    const { plan } = (await (await get('/plan')).json()) as { plan: { importsUsed: number } };
    expect(plan.importsUsed).toBe(0);
  });

  it('asks once for the same pack, and not at all about the person', async () => {
    const get = vi.fn(async () => Response.json(spread));
    await findProduct('5449000000996', get as unknown as typeof fetch);
    await findProduct('5449000000996', get as unknown as typeof fetch);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('tells a missing product from a failure', async () => {
    const missing = vi.fn(async () => new Response('{}', { status: 404 }));
    expect(await findProduct('96385074', missing as unknown as typeof fetch)).toEqual({
      ok: false,
      error: 'not_found',
    });
    const app = createApp({ findProduct: vi.fn().mockRejectedValue(new Error('down')) });
    const res = await app.request('/food/barcode/96385074');
    expect(res.status).toBe(502);
  });
});
