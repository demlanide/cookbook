import { describe, expect, it } from 'vitest';

import type { AssistantAnswer } from '@dinnershelf/shared';

import { createApp } from './app';
import { cleanAnswer } from './assistant';

const EMPTY = {
  reply: ' Hi ',
  food: null,
  water: 0,
  groceries: [],
  recipe: null,
  search: null,
  planWeek: false,
  showDay: false,
};
const ask = (app: ReturnType<typeof createApp>, body: unknown) =>
  app.request('/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-ds-device': 'device-1234567890abcdef' },
    body: JSON.stringify(body),
  });

describe('assistant', () => {
  it('keeps only what the app can act on', () => {
    const a = cleanAnswer({
      ...EMPTY,
      water: 90,
      groceries: [' milk ', ''],
      food: {
        title: 'Eggs',
        slot: null,
        daysAgo: -3,
        items: [{ name: 'Egg', portion: '2', kcal: 143.6, protein: 12, carbs: 1, fat: -4 }],
      },
      recipe: {
        title: 'Nothing',
        servings: 2,
        totalMinutes: 5,
        ingredients: [],
        steps: [],
        perServing: { kcal: 1, protein: 1, carbs: 1, fat: 1 },
      },
    });
    expect(a).toMatchObject({ reply: 'Hi', water: 12, groceries: ['milk'], recipe: null });
    expect(a.food).toMatchObject({ daysAgo: 0, items: [{ kcal: 144, fat: 0 }] });
  });

  it('answers count as AI uses; failures and bad requests do not', async () => {
    let fail = true;
    let search: string | null = 'chicken';
    const app = createApp({
      askAssistant: async () => {
        if (fail) throw new Error('down');
        return cleanAnswer({ ...EMPTY, search }) as AssistantAnswer;
      },
    });
    expect((await ask(app, { text: '  ' })).status).toBe(400);
    expect((await ask(app, { text: 'hi' })).status).toBe(502);
    fail = false;
    // Finding a recipe is free, however often.
    for (let i = 0; i < 12; i++) expect(await (await ask(app, { text: 'chicken' })).json()).toMatchObject({ ok: true });
    search = null;
    for (let i = 0; i < 10; i++) expect(await (await ask(app, { text: 'hi' })).json()).toMatchObject({ ok: true });
    expect(await (await ask(app, { text: 'hi' })).json()).toMatchObject({ ok: false, error: 'limit', limit: 10 });
  });
});
