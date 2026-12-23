import { describe, expect, it } from 'vitest';

import type { AssistantAnswer } from '@dinnershelf/shared';

import { createApp } from './app';
import { cleanAnswer, OFF_TOPIC } from './assistant';

const EMPTY = {
  onTopic: true,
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

  it('searches for the food, not for "quick" or "easy"', () => {
    const search = (q: string) => cleanAnswer({ ...EMPTY, search: q }).search;
    expect(search('chicken quick')).toBe('chicken');
    expect(search('Easy healthy soup recipes')).toBe('soup');
    // Nothing else to go by: better these words than no search at all.
    expect(search('quick recipes')).toBe('quick recipes');
    expect(search('breakfast')).toBe('breakfast');
  });

  it('leaves "to taste" to the missing amount', () => {
    const { recipe } = cleanAnswer({
      ...EMPTY,
      recipe: {
        title: 'Pasta',
        servings: 1,
        totalMinutes: 15,
        ingredients: [
          { name: 'spaghetti', englishName: 'spaghetti', quantity: 90, unit: 'g' },
          { name: 'salt', englishName: 'salt', quantity: null, unit: 'to taste' },
        ],
        steps: [{ text: 'Cook.', timerSeconds: null }],
        perServing: { kcal: 1, protein: 1, carbs: 1, fat: 1 },
      },
    });
    expect(recipe?.ingredients.map((i) => i.unit)).toEqual(['g', '']);
    expect(recipe?.source.author).toBe('Written by AI');
  });

  it('answers nothing off the subject, whatever the model wrote, and does not charge for it', async () => {
    const off = cleanAnswer({ ...EMPTY, onTopic: false, reply: 'print("hello")', search: 'python', water: 2 });
    expect(off).toMatchObject({ reply: OFF_TOPIC, search: null, water: 0, recipe: null });
    const app = createApp({ askAssistant: async () => off });
    for (let i = 0; i < 12; i++) expect(await (await ask(app, { text: 'code' })).json()).toMatchObject({ ok: true });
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
