import { describe, expect, it, vi } from 'vitest';

import { createApp } from './app';
import { openDb } from './db';

const NUTRITION = { kcal: 500, protein: 30, carbs: 50, fat: 20, fiber: null, sodium: null };

function setup() {
  const db = openDb(':memory:');
  const estimateNutrition = vi.fn(async () => NUTRITION);
  const app = createApp({
    db,
    estimateNutrition,
    estimateFood: async () => ({
      title: 'Eggs',
      items: [{ name: 'Eggs', portion: '2', kcal: 140, protein: 12, carbs: 1, fat: 10 }],
    }),
    swapIngredients: async () => ({
      ingredients: [{ name: 'Neutral oil', quantity: 1, unit: 'tbsp' }],
      steps: [],
      summary: 'Swapped',
    }),
  });
  const device = 'device-aiquota000000001';
  const post = async (path: string, body: unknown) =>
    (await (
      await app.request(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-ladle-device': device },
        body: JSON.stringify(body),
      })
    ).json()) as { ok: boolean; error?: string; nutrition?: unknown };
  const used = async () =>
    (
      (await (await app.request('/plan', { headers: { 'x-ladle-device': device } })).json()) as {
        plan: { importsUsed: number };
      }
    ).plan.importsUsed;
  return { post, used, estimateNutrition };
}

const recipe = { title: 'Salad', servings: 2, ingredients: [{ name: 'Sesame oil', quantity: 1, unit: 'tbsp' }] };
const food = { text: '2 eggs' };
const swap = { ...recipe, steps: [], replace: [0], reason: 'sesame allergy' };

describe('AI uses on the free plan', () => {
  it('food logging, calorie estimates and swaps share the 10 a month with imports', async () => {
    const { post, used } = setup();
    expect(await post('/food/estimate', food)).toMatchObject({ ok: true });
    expect(await post('/nutrition', recipe)).toMatchObject({ ok: true });
    expect(await post('/swap', swap)).toMatchObject({ ok: true });
    expect(await used()).toBe(3);

    for (let i = 3; i < 10; i++) await post('/food/estimate', food);
    expect(await used()).toBe(10);
    for (const [path, body] of [
      ['/food/estimate', food],
      ['/nutrition', recipe],
      ['/swap', swap],
    ] as const) {
      expect(await post(path, body)).toMatchObject({ ok: false, error: 'limit' });
    }
    expect(await used()).toBe(10);
  });

  it('a swap brings its new nutrition along as the same use', async () => {
    const { post, used, estimateNutrition } = setup();
    expect(await post('/swap', { ...swap, servings: 2 })).toMatchObject({ ok: true, nutrition: NUTRITION });
    expect(estimateNutrition).toHaveBeenCalledWith(
      expect.objectContaining({ ingredients: [expect.objectContaining({ name: 'Neutral oil' })] }),
    );
    expect(await used()).toBe(1);
  });
});
