import { describe, expect, it } from 'vitest';

import { formatClock, ingredientsInStep } from './cook';
import type { Ingredient } from './recipe';

const ing = (name: string): Ingredient => ({ name, quantity: 1, unit: '' });
const LIST = [
  'Salmon fillets, skin off',
  'Jasmine rice',
  'Gochujang',
  'Honey',
  'Soy sauce',
  'Fish sauce',
  'Toasted sesame oil',
  'Olive oil',
  'Cornstarch',
  'Scallions',
  'Tomatoes',
].map(ing);
const names = (step: string) => ingredientsInStep(step, LIST).map((i) => i.name);

describe('ingredientsInStep', () => {
  it('finds what a step mentions, plurals included', () => {
    expect(names('Rinse the rice and cook according to the package.')).toEqual(['Jasmine rice']);
    expect(names('Cube the salmon and toss with cornstarch.')).toEqual(['Salmon fillets, skin off', 'Cornstarch']);
    expect(names('Top with a scallion and a tomato.')).toEqual(['Scallions', 'Tomatoes']);
  });

  it('tells similar sauces and oils apart', () => {
    expect(names('Whisk gochujang, honey, soy sauce and sesame oil.')).toEqual([
      'Gochujang',
      'Honey',
      'Soy sauce',
      'Toasted sesame oil',
    ]);
    expect(names('Toss everything in the sauce.')).toEqual([]);
  });
});

describe('formatClock', () => {
  it('formats minutes and hours', () => {
    expect(formatClock(852)).toBe('14:12');
    expect(formatClock(59.2)).toBe('1:00');
    expect(formatClock(3725)).toBe('1:02:05');
    expect(formatClock(-3)).toBe('0:00');
  });
});
