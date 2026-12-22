import { describe, expect, it } from 'vitest';

import { cellKey, fillWeek, fitsDay, mealTypesOf, nextCandidate, shuffled } from './plan-week';

describe('mealTypesOf', () => {
  it.each([
    ['Birria Tacos', 780, ['lunch', 'dinner']],
    ['Red Wine Braised Lamb Shanks', 780, ['dinner']],
    ['Smoky BBQ Chicken Wraps', 480, ['lunch']],
    ['Vegan Nutella Overnight Oats', 560, ['breakfast']],
    ['High-Protein Peanut Butter & Jelly Smoothie', 447, ['breakfast', 'snack']],
    ['Courgette, Tomato and Ricotta Frittata', 480, ['breakfast', 'lunch']],
    ['Steak Haché With Waffle Fries', 780, ['dinner']],
    ["Shepherd's Pie With Gooey Cheesy Crust", 620, ['lunch', 'dinner']],
    ['Roasted Chicken Thighs with Onion Gravy', 420, ['dinner']],
    ['Fire Roasted Eggplant With Chimichurri', 260, ['dinner']],
  ])('%s', (title, kcal, meals) => expect(mealTypesOf(title, kcal)).toEqual(meals));

  it.each([
    'Cranberry Sauce',
    'Soft Dinner Rolls',
    'Perfect Mashed Potatoes',
    'All-Butter Pie Crust',
    'Spicy Coconut Margarita',
  ])('%s is not a meal', (title) => expect(mealTypesOf(title, 400)).toEqual([]));

  it('keeps sweets and tiny dishes out of lunch and dinner', () => {
    expect(mealTypesOf('Caramel Pumpkin Pie', 380)).toEqual(['snack']);
    expect(mealTypesOf('Nutella-Stuffed Pumpkin Oatmeal Cookies', 420)).toEqual(['snack']);
    expect(mealTypesOf('Cucumber Kimchi', 40)).toEqual(['snack']);
  });

  it('treats a dish without calories as a meal', () => {
    expect(mealTypesOf('Bún Gà Nướng Sả')).toEqual(['lunch', 'dinner']);
  });
});

const c = (key: string, title = key, kcal: number | null = 500) => ({ key, title, kcal });
const days = ['2026-12-21', '2026-12-22', '2026-12-23'];

describe('fillWeek', () => {
  it('fills every day and meal without repeating a recipe', () => {
    const both = ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => c(k));
    const week = fillWeek({ days, candidates: { breakfast: [], lunch: both, dinner: both } });
    expect(Object.keys(week)).toHaveLength(6);
    expect(new Set(Object.values(week).map((r) => r.key)).size).toBe(6);
  });

  it('avoids the same main two days running', () => {
    const dinner = [c('1', 'Honey Chicken'), c('2', 'Butter Chicken'), c('3', 'Beef Chili')];
    const week = fillWeek({ days, candidates: { breakfast: [], lunch: [], dinner } });
    expect(days.map((d) => week[cellKey(d, 'dinner')].key)).toEqual(['1', '3', '2']);
  });

  it('passes over dishes far above the goal while there are lighter ones', () => {
    const dinner = [c('huge', 'Feast', 1300), c('ok', 'Curry', 600)];
    const week = fillWeek({ days, candidates: { breakfast: [], lunch: [], dinner }, kcalGoal: 1600 });
    expect(week[cellKey(days[0], 'dinner')].key).toBe('ok');
    expect(week[cellKey(days[1], 'dinner')].key).toBe('huge');
    expect(week[cellKey(days[2], 'dinner')]).toBeUndefined();
  });

  it('leaves long cooking for the weekend', () => {
    const slow = { ...c('slow', 'Ragu'), minutes: 220 };
    const dinner = [slow, { ...c('fast', 'Curry'), minutes: 30 }];
    const week = fillWeek({
      days: ['2026-12-25', '2026-12-26'], // Friday, Saturday
      candidates: { breakfast: [], lunch: [], dinner },
    });
    expect(week[cellKey('2026-12-25', 'dinner')].key).toBe('fast');
    expect(week[cellKey('2026-12-26', 'dinner')].key).toBe('slow');
  });

  it('repeats only when asked and out of recipes', () => {
    const week = fillWeek({ days, candidates: { breakfast: [c('oats')], lunch: [], dinner: [] }, repeat: true });
    expect(days.map((d) => week[cellKey(d, 'breakfast')].key)).toEqual(['oats', 'oats', 'oats']);
  });
});

describe('swapping', () => {
  it('knows what fits a weekday', () => {
    expect(fitsDay({ ...c('x'), minutes: 420 }, '2026-12-22')).toBe(false);
    expect(fitsDay({ ...c('x'), minutes: 420 }, '2026-12-26')).toBe(true);
    expect(fitsDay(c('x'), '2026-12-22')).toBe(true);
  });

  it('goes to the next recipe not in the week, around the end of the list', () => {
    const pool = [c('a'), c('b'), c('c')];
    expect(nextCandidate(pool, 'a', new Set(['a', 'b']))?.key).toBe('c');
    expect(nextCandidate(pool, 'c', new Set(['c']))?.key).toBe('a');
    expect(nextCandidate(pool, 'a', new Set(['a', 'b', 'c']))).toBeNull();
  });

  it('shuffles the same way for the same seed', () => {
    const list = Array.from({ length: 20 }, (_, i) => i);
    expect(shuffled(list, 0)).toEqual(list);
    expect(shuffled(list, 3)).toEqual(shuffled(list, 3));
    expect(shuffled(list, 3)).not.toEqual(shuffled(list, 4));
    expect([...shuffled(list, 3)].sort((a, b) => a - b)).toEqual(list);
  });
});
