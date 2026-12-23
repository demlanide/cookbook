import { describe, expect, it } from 'vitest';

import { ingredientsInStep } from './cook';
import { findConflicts } from './dietary';
import { buildGroceryList } from './groceries';
import type { Ingredient } from './recipe';

const ing = (name: string, en?: string, quantity: number | null = 1, unit = ''): Ingredient => ({
  name,
  quantity,
  unit,
  ...(en ? { en } : {}),
});
const list = (ingredients: Ingredient[], staples: string[] = []) =>
  buildGroceryList(
    [{ id: 'a', title: 'A', ingredients, baseServings: 1, servings: 1, addedAt: '2026-12-23' }],
    staples,
  );

describe('recipes in other languages', () => {
  it('find allergens by the English name and show the recipe’s own', () => {
    const found = findConflicts([ing('Сливочное масло', 'Butter'), ing('Рис', 'Rice'), ing('醤油', 'Soy sauce')], {
      diets: ['vegan'],
      allergies: ['dairy', 'soy'],
    });
    expect(found.map((c) => [c.id, c.ingredients])).toEqual([
      ['dairy', ['Сливочное масло']],
      ['soy', ['醤油']],
      ['vegan', ['Сливочное масло']],
    ]);
  });

  it('go on the grocery list in their own words, in the right aisle', () => {
    const items = list(
      [ing('Куриное филе, кубиками', 'Chicken breast'), ing('Лук', 'Onion'), ing('Соль', 'Salt'), ing('Вода', 'Water')],
      ['Salt'],
    );
    expect(items.map((i) => [i.name, i.aisle])).toEqual([
      ['Лук', 'Produce'],
      ['Куриное филе', 'Protein & dairy'],
    ]);
  });

  it('keep their letters even without an English name', () => {
    expect(list([ing('Гречка'), ing('豆腐（絹）')]).map((i) => i.name)).toEqual(['Гречка', '豆腐']);
  });

  it('add up with the same food from an English recipe', () => {
    const items = list([ing('Mehl', 'Flour', 200, 'g'), ing('Flour', undefined, 100, 'g')]);
    expect(items.map((i) => [i.name, i.qty])).toEqual([['Mehl', '300 g']]);
  });

  it('are found in a step whatever the ending, or without spaces', () => {
    const ru = [ing('Мука', 'Flour'), ing('Курица', 'Chicken'), ing('Лук', 'Onion')];
    expect(ingredientsInStep('Обваляйте курицу в муке', ru).map((i) => i.name)).toEqual(['Мука', 'Курица']);
    const ja = [ing('醤油', 'Soy sauce'), ing('砂糖', 'Sugar')];
    expect(ingredientsInStep('醤油を加えて混ぜる', ja).map((i) => i.name)).toEqual(['醤油']);
  });
});
