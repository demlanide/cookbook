import { describe, expect, it } from 'vitest';

import { conflictSummary, findConflicts, stepWarning } from './dietary';
import { dailyCalories, macroGoals } from './goals';
import { aisleFor, buildGroceryList, groceryKey, isStaple, sumAmounts, type GrocerySource } from './groceries';
import type { Ingredient } from './recipe';
import { addDays, dayKey, slotForTime, weekLabel, weekStart } from './week';

const ing = (name: string, quantity: number | null = 1, unit = ''): Ingredient => ({ name, quantity, unit });

describe('week', () => {
  it('starts on Monday', () => {
    expect(dayKey(weekStart(new Date(2026, 10, 4)))).toBe('2026-11-02'); // Wednesday
    expect(dayKey(weekStart(new Date(2026, 10, 8)))).toBe('2026-11-02'); // Sunday
    expect(dayKey(weekStart(new Date(2026, 10, 2)))).toBe('2026-11-02'); // Monday
  });
  it('labels weeks across months', () => {
    expect(weekLabel(new Date(2026, 10, 2))).toBe('Nov 2 – 8');
    expect(weekLabel(new Date(2026, 10, 30))).toBe('Nov 30 – Dec 6');
  });
  it('adds calendar days across a DST change', () => {
    expect(dayKey(addDays(new Date(2026, 2, 28), 1))).toBe('2026-03-29');
    expect(dayKey(addDays(new Date(2026, 2, 29), 1))).toBe('2026-03-30');
  });
  it('guesses the meal from the time', () => {
    expect(slotForTime(new Date(2026, 0, 1, 8))).toBe('breakfast');
    expect(slotForTime(new Date(2026, 0, 1, 13))).toBe('lunch');
    expect(slotForTime(new Date(2026, 0, 1, 16))).toBe('snack');
    expect(slotForTime(new Date(2026, 0, 1, 19, 30))).toBe('dinner');
  });
});

describe('goals', () => {
  it('matches the design example', () => {
    // 32 y, 168 cm, 64 kg, female: 1,369 kcal at rest × 1.375 light activity = 1,882 → 1,900.
    const kcal = dailyCalories({
      sex: 'female',
      age: 32,
      heightCm: 168,
      weightKg: 64,
      activity: 'light',
      goal: 'maintain',
    });
    expect(kcal).toBe(1900);
  });
  it('never goes below 1,200', () => {
    expect(dailyCalories({ sex: 'female', age: 90, heightCm: 140, weightKg: 38, activity: 'low', goal: 'lose' })).toBe(
      1200,
    );
  });
  it('splits macros', () => {
    expect(macroGoals(2100, 'balanced')).toEqual({ protein: 142, carbs: 221, fat: 72 });
  });
});

describe('dietary', () => {
  const salmonBowl = [
    'Salmon fillets',
    'Jasmine rice',
    'Gochujang',
    'Soy sauce',
    'Toasted sesame oil',
    'Honey',
    'Scallions',
  ].map((n) => ing(n));

  it('finds allergens and names where', () => {
    const c = findConflicts(salmonBowl, { diets: [], allergies: ['sesame', 'peanuts'] });
    expect(c).toEqual([{ kind: 'allergy', id: 'sesame', label: 'Sesame', ingredients: ['Toasted sesame oil'] }]);
    expect(conflictSummary(c)).toEqual({
      title: 'Contains sesame, on your avoid list',
      detail: 'In toasted sesame oil. Always check labels.',
    });
  });

  it('does not trip on look-alikes', () => {
    const tricky = [
      'Eggplant',
      'Butternut squash',
      'Peanut butter',
      'Coconut milk',
      'Nutmeg',
      'Cream of tartar',
      'Almond flour',
      'Corn tortillas',
      'Oyster mushrooms',
    ].map((n) => ing(n));
    const c = findConflicts(tricky, { diets: [], allergies: ['eggs', 'dairy', 'gluten', 'shellfish'] });
    expect(c).toEqual([]);
    expect(findConflicts(tricky, { diets: [], allergies: ['tree_nuts'] })[0].ingredients).toEqual(['Almond flour']);
  });

  it('checks diets', () => {
    expect(findConflicts(salmonBowl, { diets: ['pescatarian'], allergies: [] })).toEqual([]);
    expect(findConflicts(salmonBowl, { diets: ['vegetarian'], allergies: [] })[0].ingredients).toEqual([
      'Salmon fillets',
    ]);
    expect(findConflicts(salmonBowl, { diets: ['vegan'], allergies: [] })[0].ingredients).toEqual([
      'Salmon fillets',
      'Honey',
    ]);
    expect(
      findConflicts([ing('Chicken stock'), ing('Vegan chicken pieces')], { diets: ['vegetarian'], allergies: [] })[0]
        .ingredients,
    ).toEqual(['Chicken stock']);
    expect(
      findConflicts([ing('Red wine vinegar'), ing('Mirin')], { diets: ['halal'], allergies: [] })[0].ingredients,
    ).toEqual(['Mirin']);
    expect(findConflicts([ing('Chicken thighs'), ing('Butter')], { diets: ['kosher'], allergies: [] })[0].id).toBe(
      'meat_and_dairy',
    );
  });

  it('warns on the step that uses it', () => {
    const prefs = { diets: [], allergies: ['sesame' as const] };
    expect(stepWarning('Whisk gochujang, honey, soy sauce and sesame oil.', salmonBowl, prefs)).toBe(
      'Toasted sesame oil is on your avoid list. Check for a swap.',
    );
    expect(stepWarning('Cook the rice.', salmonBowl, prefs)).toBeNull();
  });
});

describe('groceries', () => {
  it('normalizes names into merge keys', () => {
    expect(groceryKey('Garlic cloves, minced')).toBe('garlic');
    expect(groceryKey('Tomatoes (ripe)')).toBe('tomato');
    expect(groceryKey('fresh Baby spinach')).toBe('baby spinach');
  });

  it('knows one food by its different names', () => {
    const same = (...names: string[]) => expect(new Set(names.map(groceryKey)).size, names.join(' / ')).toBe(1);
    same('Garlic', 'Garlic cloves', 'garlic clove', 'Cloves of garlic', 'Minced garlic', 'Garlic bulb');
    same('Scallions', 'Green onions', 'Spring onion', 'Green onion whites');
    same('Cilantro', 'Fresh coriander', 'Coriander leaves', 'Cilantro stems');
    same('Celery', 'Celery stalks', 'Celery ribs');
    same('Fresh thyme', 'Thyme sprigs', 'Fresh thyme leaves', 'Sprigs of thyme');
    same('Eggs', 'Large egg', 'Egg yolks');
    same('Lemon', 'Lemons', 'Lemon juice', 'Lemon zest', 'Freshly squeezed lemon juice');
    same('Ground beef', 'Minced beef', 'Beef mince');
    same('Chicken stock', 'Chicken broth');
    same('Extra-virgin olive oil', 'Olive oil');
    same('Red chilli', 'Red chili', 'Red chilies');
  });

  it('keeps foods apart that only sound alike', () => {
    const apart = (...names: string[]) =>
      expect(new Set(names.map(groceryKey)).size, names.join(' / ')).toBe(names.length);
    apart('Garlic', 'Garlic powder', 'Ground cloves', 'Garlic butter');
    apart('Thyme', 'Dried thyme');
    apart('Cilantro', 'Ground coriander', 'Coriander seeds');
    apart('Butter', 'Salted butter', 'Peanut butter', 'Butter beans');
    apart('Lemon', 'Lemon extract', 'Lemongrass', 'Lemon pepper');
    apart('Egg', 'Eggplant', 'Egg noodles');
    apart('Beef', 'Ground beef');
    apart('Ginger', 'Ground ginger');
    apart('Bay leaves', 'Basil leaves');
  });

  it('adds up pieces of the same food', () => {
    const one = (id: string, ingredients: Ingredient[]): GrocerySource => ({
      id,
      title: id,
      ingredients,
      baseServings: 1,
      servings: 1,
      addedAt: '2026-12-01T10:00:00Z',
    });
    const list = buildGroceryList(
      [
        one('A', [ing('Garlic cloves', 3), ing('Lemon', 1), ing('Butter', 2, 'tbsp'), ing('Egg yolks', 2)]),
        one('B', [ing('Garlic', 1, 'clove'), ing('Lemon juice', 2, 'tbsp'), ing('Unsalted butter', 1, 'tbsp')]),
        one('C', [ing('Garlic', 2, 'cloves'), ing('Lemon juice', 1, 'tbsp'), ing('Large eggs', 3)]),
      ],
      [],
    );
    expect(Object.fromEntries(list.map((i) => [i.name, i.qty]))).toEqual({
      Garlic: '6 cloves',
      Lemon: '1 + 3 tbsp juice',
      'Unsalted butter': '3 tbsp',
      Eggs: '2 yolks + 3',
    });
  });

  it('sorts into aisles', () => {
    expect(aisleFor('Scallions')).toBe('Produce');
    expect(aisleFor('Chicken stock')).toBe('Pantry');
    expect(aisleFor('Peanut butter')).toBe('Pantry');
    expect(aisleFor('Greek yogurt')).toBe('Protein & dairy');
    expect(aisleFor('Frozen berries')).toBe('Frozen & bakery');
    expect(aisleFor('Corn tortillas')).toBe('Frozen & bakery');
    expect(aisleFor('Gochujang')).toBe('Pantry');
    expect(aisleFor('Za’atar blend thing')).toBe('Other');
  });

  it('knows staples', () => {
    expect(isStaple('Kosher salt', ['Salt'])).toBe(true);
    expect(isStaple('Salt and pepper, to taste', ['Black pepper'])).toBe(true);
    expect(isStaple('Red bell pepper', ['Black pepper'])).toBe(false);
    expect(isStaple('Rice vinegar', ['Rice'])).toBe(false);
    expect(isStaple('Jasmine rice', ['Rice'])).toBe(true);
    expect(isStaple('Smoked paprika', ['Spices'])).toBe(true);
    expect(isStaple('Brown sugar', ['Sugar'])).toBe(false);
  });

  it('adds amounts', () => {
    expect(
      sumAmounts([
        { amount: 1, unit: 'tbsp' },
        { amount: 2, unit: 'tbsp' },
      ]),
    ).toBe('3 tbsp');
    expect(
      sumAmounts([
        { amount: 1, unit: 'tbsp' },
        { amount: 3, unit: 'tsp' },
      ]),
    ).toBe('2 tbsp');
    expect(
      sumAmounts([
        { amount: 300, unit: 'g' },
        { amount: 1, unit: 'kg' },
      ]),
    ).toBe('1.3 kg');
    expect(
      sumAmounts([
        { amount: 150, unit: 'ml' },
        { amount: 1, unit: 'cup' },
      ]),
    ).toBe('387 ml');
    expect(
      sumAmounts([
        { amount: 2, unit: '' },
        { amount: 1, unit: '' },
      ]),
    ).toBe('3');
    expect(
      sumAmounts([
        { amount: 2, unit: 'cloves' },
        { amount: 100, unit: 'g' },
      ]),
    ).toBe('100 g + 2 cloves');
    expect(sumAmounts([])).toBe('');
  });

  it('builds a merged, scaled list without staples', () => {
    const src = (
      id: string,
      title: string,
      ingredients: Ingredient[],
      base: number,
      servings: number,
    ): GrocerySource => ({
      id,
      title,
      ingredients,
      baseServings: base,
      servings,
      addedAt: `2026-11-0${id}T10:00:00Z`,
    });
    const list = buildGroceryList(
      [
        src(
          '1',
          'Salmon Bowl',
          [ing('Scallions', 2), ing('Olive oil', 1, 'tbsp'), ing('Salmon fillets', 2), ing('Water', 1, 'cup')],
          2,
          4,
        ),
        src('2', 'Birria Tacos', [ing('Scallions', 2), ing('Corn tortillas', 8), ing('Salt', null, 'to taste')], 4, 4),
      ],
      ['Olive oil', 'Salt'],
    );
    expect(list.map((i) => [i.name, i.aisle, i.qty, i.from.join(', ')])).toEqual([
      ['Scallions', 'Produce', '6', 'Salmon Bowl, Birria Tacos'],
      ['Salmon fillets', 'Protein & dairy', '4', 'Salmon Bowl'],
      ['Corn tortillas', 'Frozen & bakery', '8', 'Birria Tacos'],
    ]);
    expect(list[0].latestAt).toBe('2026-11-02T10:00:00Z');
  });
});
