import { describe, expect, it } from 'vitest';

import { parseWater } from './assistant';

describe('parseWater', () => {
  it('knows plain water', () => {
    expect(parseWater('water')).toBe(1);
    expect(parseWater('A glass of water')).toBe(1);
    expect(parseWater('2 glasses of water')).toBe(2);
    expect(parseWater('I drank three cups of water.')).toBe(3);
  });
  it('leaves everything else to the assistant', () => {
    for (const t of [
      'watermelon',
      'how much water should I drink',
      'coconut water',
      '500 ml water',
      '0 water',
      '40 glasses of water',
    ])
      expect(parseWater(t)).toBeNull();
  });
});
