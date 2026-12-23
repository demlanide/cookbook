import { describe, expect, it } from 'vitest';

import { portionOf, productCode, type Product } from './barcode';

describe('barcodes', () => {
  it('takes real product codes and refuses misreads', () => {
    expect(productCode('3017620422003')).toBe('3017620422003');
    expect(productCode('0 49000 02891 1')).toBe('049000028911');
    expect(productCode('96385074')).toBe('96385074');
    expect(productCode('3017620422004')).toBeNull();
    expect(productCode('https://example.com')).toBeNull();
    expect(productCode('')).toBeNull();
  });

  it('writes out short American codes', () => {
    expect(productCode('04252614', 'upc_e')).toBe('042100005264');
    expect(productCode('04252614')).toBe('042100005264');
    expect(productCode('04252615', 'upc_e')).toBeNull();
  });

  it('counts a portion', () => {
    const p: Product = {
      code: '3017620422003',
      name: 'Nutella',
      brand: 'Ferrero',
      unit: 'g',
      per100: { kcal: 539, protein: 6.3, carbs: 57.5, fat: 30.9 },
      serving: 15,
      pack: 400,
    };
    expect(portionOf(p, 15)).toEqual({
      name: 'Ferrero Nutella',
      portion: '15 g',
      kcal: 81,
      protein: 1,
      carbs: 9,
      fat: 5,
    });
    expect(portionOf({ ...p, name: 'Ferrero Nutella' }, 100).name).toBe('Ferrero Nutella');
  });
});
