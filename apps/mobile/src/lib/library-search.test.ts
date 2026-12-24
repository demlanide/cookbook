import { describe, expect, it, vi } from 'vitest';

import { chipName, type Collection, type Recipe } from '@dinnershelf/shared';

vi.mock('@/i18n', () => ({ lang: 'en', inSentence: (s: string) => s.toLowerCase() }));

import { commonIngredients, hasIngredient, searchByIngredients, searchText } from './library-search';

function recipe(id: string, title: string, ingredients: string[], extra: Partial<Recipe> = {}): Recipe {
  return {
    id,
    title,
    source: { platform: 'tiktok', url: null, author: null },
    totalMinutes: 30,
    servings: 2,
    ingredients: ingredients.map((name) => ({ name, quantity: 1, unit: '' })),
    steps: [],
    nutrition: null,
    tone: '#C98F6B',
    imageUri: null,
    notes: '',
    cookedCount: 0,
    lastCookedAt: null,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
    collectionIds: [],
    ...extra,
  };
}

const shawarma = recipe(
  'a',
  'Sheet-Pan Chicken Shawarma',
  ['Chicken thighs', 'Garlic', 'Lemons, juiced', 'Olive oil', 'Salt'],
  {
    collectionIds: ['wk'],
  },
);
const orzo = recipe('b', 'Lemon Garlic Orzo', ['Orzo', 'Lemon zest', 'Garlic', 'Parmesan', 'Salt']);
const chickpeas = recipe('c', 'Creamy Tuscan Chickpeas', ['Chickpeas', 'Spinach', 'Crème fraîche'], {
  source: { platform: 'instagram', url: null, author: '@nutrientmatters' },
});
const all = [shawarma, orzo, chickpeas];
const weeknight: Collection = { id: 'wk', name: 'Weeknight', tone: '#000', pinned: false, createdAt: '' };

describe('library text search', () => {
  it('finds by title, ingredient, creator and collection, title matches first', () => {
    expect(searchText(all, [weeknight], 'lemon').map((r) => r.id)).toEqual(['b', 'a']);
    expect(searchText(all, [weeknight], 'creme').map((r) => r.id)).toEqual(['c']);
    expect(searchText(all, [weeknight], 'nutrient').map((r) => r.id)).toEqual(['c']);
    expect(searchText(all, [weeknight], 'weeknight').map((r) => r.id)).toEqual(['a']);
  });

  it('needs every word, and an empty query keeps everything', () => {
    expect(searchText(all, [], 'garlic orzo').map((r) => r.id)).toEqual(['b']);
    expect(searchText(all, [], '  ')).toHaveLength(3);
  });
});

describe('use what I have', () => {
  it('matches whole words, singular or plural', () => {
    expect(hasIngredient('Lemons, juiced', 'lemon')).toBe(true);
    expect(hasIngredient('Eggs', 'egg')).toBe(true);
    expect(hasIngredient('Tomatoes', 'tomato')).toBe(true);
    expect(hasIngredient('Chickpeas', 'pea')).toBe(false);
    expect(hasIngredient('Chicken thighs', 'chicken')).toBe(true);
  });

  it('ranks by how much of the recipe you have and lists what is missing, ignoring salt and oil', () => {
    const hits = searchByIngredients(all, ['chicken', 'lemon', 'garlic']);
    expect(hits.map((h) => h.recipe.id)).toEqual(['a', 'b']);
    expect(hits[0]).toMatchObject({ have: 3, total: 3, missing: [] });
    expect(hits[1]).toMatchObject({ have: 2, total: 4, missing: ['orzo', 'parmesan'] });
    expect(searchByIngredients(all, [])).toEqual([]);
  });

  it('names chips after the food, not how it is cut or bought', () => {
    expect(chipName('Wild salmon filets')).toBe('salmon');
    expect(chipName('Black sesame seeds')).toBe('sesame');
    expect(chipName('Boneless skinless chicken thighs')).toBe('chicken');
    expect(chipName('Soy sauce')).toBe('soy sauce');
    expect(chipName('Panko bread crumbs')).toBe('bread crumbs');
    expect(chipName('Red pepper flakes or aleppo pepper')).toBe('pepper flakes');
  });

  it('keeps names whole, with their accents, in a recipe written in another language', () => {
    const es = recipe('d', 'Ensalada', [], {
      ingredients: [
        { name: 'Salsa de soya', en: 'Soy sauce', quantity: 1, unit: '' },
        { name: 'Aceite de oliva', en: 'Olive oil', quantity: 1, unit: '' },
        { name: 'Plátanos, maduros', en: 'Bananas', quantity: 1, unit: '' },
        { name: '卵', en: 'Eggs', quantity: 1, unit: '' },
        { name: 'Æg', en: 'Eggs', quantity: 1, unit: '' },
      ],
    });
    expect(commonIngredients([es])).toEqual(['Salsa de soya', 'Plátanos', '卵', 'Æg']);
    const [hit] = searchByIngredients([es], ['Salsa de soya']);
    expect(hit).toMatchObject({ have: 1, total: 4, missing: ['plátanos', '卵', 'æg'] });
  });

  it('offers the ingredients this library uses most', () => {
    expect(commonIngredients(all).slice(0, 1)).toEqual(['garlic']);
    expect(commonIngredients(all)).not.toContain('salt');
  });
});
