import type { Lang } from './languages';

export type PluralForm = 'one' | 'few' | 'many' | 'other';

/** Which forms each language's catalog has, in this order; the last one is for everything else. */
export function pluralForms(lang: Lang): PluralForm[] {
  switch (lang) {
    case 'ja':
    case 'ko':
    case 'zh-Hans':
    case 'zh-Hant':
      return ['other'];
    case 'ru':
    case 'uk':
    case 'pl':
      return ['one', 'few', 'many'];
    case 'cs':
      return ['one', 'few', 'other'];
    default:
      return ['one', 'other'];
  }
}

/** The form a whole number takes (CLDR). Hermes has no Intl.PluralRules to ask. */
export function pluralForm(lang: Lang, n: number): PluralForm {
  const i = Math.abs(Math.trunc(n));
  const whole = i === Math.abs(n);
  const d = i % 10;
  const h = i % 100;
  switch (lang) {
    case 'ja':
    case 'ko':
    case 'zh-Hans':
    case 'zh-Hant':
      return 'other';
    case 'ru':
    case 'uk':
      if (!whole) return 'few';
      if (d === 1 && h !== 11) return 'one';
      return d >= 2 && d <= 4 && !(h >= 12 && h <= 14) ? 'few' : 'many';
    case 'pl':
      if (!whole) return 'few';
      if (i === 1) return 'one';
      return d >= 2 && d <= 4 && !(h >= 12 && h <= 14) ? 'few' : 'many';
    case 'cs':
      if (!whole) return 'other';
      return i === 1 ? 'one' : i >= 2 && i <= 4 ? 'few' : 'other';
    case 'fr':
    case 'pt-BR':
      return i <= 1 ? 'one' : 'other';
    default:
      return whole && i === 1 ? 'one' : 'other';
  }
}
