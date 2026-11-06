import { describe, expect, it } from 'vitest';
import { formatQuantity, ingredientAmount } from './scale';

describe('formatQuantity', () => {
  it('formats whole numbers and common fractions', () => {
    expect(formatQuantity(2)).toBe('2');
    expect(formatQuantity(0.5)).toBe('½');
    expect(formatQuantity(1.5)).toBe('1½');
    expect(formatQuantity(1 / 3)).toBe('⅓');
    expect(formatQuantity(2.75)).toBe('2¾');
  });
  it('rounds up to the next whole number near the top', () => {
    expect(formatQuantity(1.95)).toBe('2');
  });
  it('never shows an empty amount for tiny quantities', () => {
    expect(formatQuantity(0.1)).toBe('¼');
  });
  it('rounds large amounts to whole numbers', () => {
    expect(formatQuantity(12.4)).toBe('12');
  });
});

describe('ingredientAmount', () => {
  it('scales from base servings', () => {
    expect(ingredientAmount({ name: 'Rice', quantity: 1, unit: 'cup' }, 2, 3)).toBe('1½ cup');
    expect(ingredientAmount({ name: 'Avocado', quantity: 1, unit: '' }, 2, 4)).toBe('2');
  });
  it('keeps unmeasured ingredients as text', () => {
    expect(ingredientAmount({ name: 'Salt', quantity: null, unit: 'to taste' }, 2, 4)).toBe('to taste');
  });
});

describe('estimated amounts', () => {
  it('reads as an estimate, scaled like any other', () => {
    const ing = { name: 'Chicken thighs', quantity: 600, unit: 'g', estimated: true };
    expect(ingredientAmount(ing, 4, 4)).toBe('≈ 600 g');
    expect(ingredientAmount(ing, 4, 2)).toBe('≈ 300 g');
    expect(ingredientAmount({ ...ing, estimated: undefined }, 4, 4)).toBe('600 g');
  });
});
