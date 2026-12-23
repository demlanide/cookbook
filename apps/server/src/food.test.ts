import { describe, expect, it, vi } from 'vitest';

import { createApp } from './app';
import { cleanEstimate } from './food';

const post = (app: ReturnType<typeof createApp>, body: unknown) =>
  app.request('/food/estimate', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-ds-device': 'device-food-test-000001' },
    body: JSON.stringify(body),
  });

describe('cleanEstimate', () => {
  it('rounds, drops blank rows and impossible numbers', () => {
    expect(
      cleanEstimate({
        isFood: true,
        title: ' Eggs on toast ',
        items: [
          { name: 'Eggs', portion: '2 large', kcal: 143.4, protein: 12.6, carbs: 0.7, fat: 9.5 },
          { name: ' ', portion: '', kcal: 50, protein: 0, carbs: 0, fat: 0 },
          { name: 'Toast', portion: '1 slice', kcal: -5, protein: Number.NaN, carbs: 13, fat: 1 },
        ],
      }),
    ).toEqual({
      title: 'Eggs on toast',
      items: [
        { name: 'Eggs', portion: '2 large', kcal: 143, protein: 13, carbs: 1, fat: 10 },
        { name: 'Toast', portion: '1 slice', kcal: 0, protein: 0, carbs: 13, fat: 1 },
      ],
    });
  });
  it('is null when there is nothing to eat', () => {
    expect(cleanEstimate({ isFood: false, title: '', items: [] })).toBeNull();
  });
});

describe('POST /food/estimate', () => {
  it('returns the estimate, or not_food', async () => {
    const estimateFood = vi
      .fn()
      .mockResolvedValueOnce({
        title: 'Latte',
        items: [{ name: 'Latte', portion: '12 oz', kcal: 190, protein: 10, carbs: 15, fat: 7 }],
      })
      .mockResolvedValueOnce(null);
    const app = createApp({ estimateFood });
    expect(await (await post(app, { text: 'oat latte' })).json()).toMatchObject({
      ok: true,
      estimate: { title: 'Latte' },
    });
    expect(await (await post(app, { text: 'a chair' })).json()).toMatchObject({ ok: false, error: 'not_food' });
    expect(estimateFood).toHaveBeenCalledWith({ text: 'oat latte', images: [], lang: null });
  });

  it('needs text or a photo', async () => {
    const app = createApp({ estimateFood: vi.fn() });
    expect((await post(app, { text: '  ' })).status).toBe(400);
    expect((await post(app, { images: ['x'.repeat(50)] })).status).toBe(400);
  });
});
