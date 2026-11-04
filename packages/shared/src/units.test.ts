import { describe, expect, it } from 'vitest';

import { ingredientAmount } from './scale';
import { convertAmount, convertTemperatures } from './units';

const ing = (quantity: number, unit: string) => ({ name: 'x', quantity, unit });

describe('units', () => {
  it('converts US amounts to metric, rounded like a cook would', () => {
    expect(convertAmount({ quantity: 8, unit: 'oz' }, 'metric')).toEqual({ quantity: 230, unit: 'g' });
    expect(convertAmount({ quantity: 2.5, unit: 'lbs' }, 'metric')).toEqual({ quantity: 1.1, unit: 'kg' });
    expect(convertAmount({ quantity: 1, unit: 'cup' }, 'metric')).toEqual({ quantity: 240, unit: 'ml' });
    expect(convertAmount({ quantity: 2, unit: 'tbsp' }, 'metric')).toEqual({ quantity: 2, unit: 'tbsp' });
  });

  it('converts metric amounts to US', () => {
    expect(ingredientAmount(ing(150, 'g'), 2, 2, 'us')).toBe('5¼ oz');
    expect(ingredientAmount(ing(1, 'kg'), 2, 2, 'us')).toBe('2¼ lb');
    expect(ingredientAmount(ing(250, 'ml'), 2, 2, 'us')).toBe('1 cup');
    expect(ingredientAmount(ing(30, 'ml'), 2, 2, 'us')).toBe('2 tbsp');
    expect(ingredientAmount(ing(2, 'cloves'), 2, 2, 'us')).toBe('2 cloves');
  });

  it('leaves amounts alone without a preference', () => {
    expect(ingredientAmount(ing(1.5, 'cup'), 2, 2)).toBe('1½ cup');
    expect(ingredientAmount(ing(1.2, 'kg'), 2, 2, 'metric')).toBe('1.2 kg');
  });

  it('converts oven temperatures in step text', () => {
    expect(convertTemperatures('Air-fry at 200°C for 10 min.', 'us')).toBe('Air-fry at 400°F for 10 min.');
    expect(convertTemperatures('Bake at 350 °F until golden.', 'metric')).toBe('Bake at 180°C until golden.');
    expect(convertTemperatures('Bake at 350°F.', 'us')).toBe('Bake at 350°F.');
  });
});
