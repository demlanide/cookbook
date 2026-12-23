import { describe, expect, it } from 'vitest';

import { translator } from './core';
import { pickLang } from './languages';

describe('language', () => {
  it('takes the first language the app speaks', () => {
    expect(pickLang([{ languageCode: 'ka' }, { languageCode: 'uk' }, { languageCode: 'ru' }])).toBe('uk');
    expect(pickLang([{ languageCode: 'ka' }])).toBe('en');
    expect(pickLang([{ languageCode: 'pt', languageRegionCode: 'PT' }])).toBe('pt-BR');
    expect(pickLang([{ languageCode: 'nn' }])).toBe('nb');
    expect(pickLang([{ languageCode: 'zh', languageScriptCode: 'Hant' }])).toBe('zh-Hant');
    expect(pickLang([{ languageCode: 'zh', languageRegionCode: 'HK' }])).toBe('zh-Hant');
    expect(pickLang([{ languageCode: 'zh', languageScriptCode: 'Hans', languageRegionCode: 'HK' }])).toBe('zh-Hans');
  });

  it('fills in values and falls back to English', () => {
    const { t, tn } = translator('ru', {
      'Resets {day}': 'Обновится {day}',
      '{n} recipes': ['{n} рецепт', '{n} рецепта', '{n} рецептов'],
    });
    expect(t('Resets {day}', { day: '1 янв.' })).toBe('Обновится 1 янв.');
    expect(t('Not translated {x}', { x: 1 })).toBe('Not translated 1');
    const count = (n: number) => tn(n, '{n} recipe', '{n} recipes');
    expect([1, 2, 5, 11, 12, 21, 22, 111].map(count)).toEqual([
      '1 рецепт',
      '2 рецепта',
      '5 рецептов',
      '11 рецептов',
      '12 рецептов',
      '21 рецепт',
      '22 рецепта',
      '111 рецептов',
    ]);
    expect([1, 2].map((n) => tn(n, '{n} meal', '{n} meals'))).toEqual(['1 meal', '2 meals']);
  });
});
