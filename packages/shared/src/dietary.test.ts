import { describe, expect, it } from 'vitest';

import { findConflicts } from './dietary';
import type { Ingredient } from './recipe';

const ing = (...names: string[]): Ingredient[] => names.map((name) => ({ name, quantity: 1, unit: '' }));
const ids = (names: string[], diet: 'vegan' | 'vegetarian' | 'pescatarian') =>
  findConflicts(ing(...names), { diets: [diet], allergies: [] }).map((c) => c.id);

describe('diet rules', () => {
  it('know meat by its cut, not just the animal', () => {
    for (const name of [
      'Cote de boeuf',
      'Chuck roast, cut into cubes',
      'Ribeye steaks',
      'Lamb shank',
      'Beef tallow',
      'Chicken thighs',
    ])
      expect(ids([name], 'vegetarian')).toEqual(['vegetarian']);
  });

  it('know fish by its name', () => {
    for (const name of ['Monkfish fillet', 'Sea bream fillet, skin off', 'Branzino', 'Smoked lox', 'Hake'])
      expect(ids([name], 'vegan')).toEqual(['vegan']);
  });

  it('let plant foods through', () => {
    expect(
      ids(['Red lentils', 'Butternut squash', 'Cauliflower steaks', 'Coconut milk', 'Solero tomatoes'], 'vegan'),
    ).toEqual([]);
    expect(ids(['Cauliflower wings', 'Goat cheese', "Goat's milk yogurt"], 'vegetarian')).toEqual([]);
  });

  it('leave fish to pescatarians', () => {
    expect(ids(['Monkfish fillet'], 'pescatarian')).toEqual([]);
    expect(ids(['Chuck roast'], 'pescatarian')).toEqual(['pescatarian']);
  });

  it('read a note naming the part of the recipe as just that, not as the ingredient', () => {
    expect(ids(['Flour (egg mix)', 'Turmeric (hollandaise)', 'Kala namak (divided, hollandaise)'], 'vegan')).toEqual(
      [],
    );
    expect(ids(['Water (for the sauce)', 'Sugar (topping)'], 'vegan')).toEqual([]);
    expect(ids(['Butter (for the sauce)'], 'vegan')).toEqual(['vegan']);
    expect(ids(['Oil (bacon fat)'], 'vegetarian')).toEqual(['vegetarian']);
    expect(ids(['Stock (chicken or vegetable)'], 'vegetarian')).toEqual(['vegetarian']);
  });

  it('let plant-based stand-ins and swaps in brackets through', () => {
    expect(
      ids(
        [
          'Vegan cream cheese, softened',
          'Vegan Parmesan cheese (for garnish)',
          'Unsweetened vegan heavy cream or whipping cream',
          'Coconut whipped cream (optional, for serving)',
          'Vegan/allergy-free butter, cold and cubed',
          'Unsweetened non-dairy milk, as needed',
          "Bob's Red Mill egg replacer, prepared",
          'Maple syrup (or honey or agave nectar)',
          'Nutritional yeast flakes (for the walnut parmesan)',
        ],
        'vegan',
      ),
    ).toEqual([]);
    expect(ids(['Heavy cream'], 'vegan')).toEqual(['vegan']);
    expect(ids(['Butter (or vegan butter)'], 'vegan')).toEqual(['vegan']);
    expect(ids(['Honey'], 'vegan')).toEqual(['vegan']);
    expect(ids(['2 eggs'], 'vegan')).toEqual(['vegan']);
  });

  it('know store-bought cookies and pretzels carry gluten', () => {
    const gf = (n: string) => findConflicts(ing(n), { diets: [], allergies: ['gluten'] }).length;
    expect(gf('Oreo cookies, crushed')).toBe(1);
    expect(gf('Mini pretzels')).toBe(1);
    expect(gf('Gluten-free Oreos')).toBe(0);
  });
});
