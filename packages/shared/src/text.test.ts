import { describe, expect, it } from 'vitest';

import { findStepTimer, parseAmount } from './text';

describe('parseAmount', () => {
  it.each([
    ['2', 2, ''],
    ['1½ cup', 1.5, 'cup'],
    ['1 1/2 cups', 1.5, 'cups'],
    ['1/2 tsp', 0.5, 'tsp'],
    ['½ onion', 0.5, 'onion'],
    ['0,5 kg', 0.5, 'kg'],
    ['2 × 150 g', 2, '× 150 g'],
  ])('%s', (input, quantity, unit) => expect(parseAmount(input)).toEqual({ quantity, unit }));

  it('reads a unit written before the number', () => {
    expect(parseAmount('大さじ2')).toEqual({ quantity: 2, unit: '大さじ' });
    expect(parseAmount('큰술 1.5')).toEqual({ quantity: 1.5, unit: '큰술' });
    expect(parseAmount('約200g')).toEqual({ quantity: 200, unit: 'g' });
    expect(parseAmount('適量')).toEqual({ quantity: null, unit: '適量' });
  });

  it('keeps words without a number as the unit', () => {
    expect(parseAmount('to taste')).toEqual({ quantity: null, unit: 'to taste' });
    expect(parseAmount('')).toEqual({ quantity: null, unit: '' });
  });
});

describe('findStepTimer', () => {
  it.each([
    ['Bake for 20 minutes until golden.', 1200],
    ['Simmer 10–12 min.', 720],
    ['Let it rest 1 hour.', 3600],
    ['Air-fry at 200°C for 10-12 min', 720],
    ['Rest 1.5 hrs', 5400],
    ['Варите 15 минут на медленном огне', 900],
    ['Запікайте 1 годину', 3600],
    ['20 Minuten backen', 1200],
    ['Cuire 10 à 12 minutes', 720],
    ['Hornear 45 minutos', 2700],
    ['弱火で20分煮る', 1200],
    ['끓는 물에 10분 삶는다', 600],
    ['Piecz 30 minut', 1800],
    ['Kokos i 1,5 time', 5400],
  ])('%s', (text, seconds) => expect(findStepTimer(text)).toBe(seconds));

  it('ignores steps without a duration', () => {
    expect(findStepTimer('Add 2 cups of flour.')).toBeNull();
    expect(findStepTimer('Serve.')).toBeNull();
  });
});
