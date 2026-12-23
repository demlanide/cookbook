/** The languages the app speaks. English is what the code is written in. */
export const LANGS = [
  'en',
  'es',
  'pt-BR',
  'fr',
  'de',
  'it',
  'nl',
  'sv',
  'da',
  'nb',
  'fi',
  'pl',
  'cs',
  'tr',
  'ru',
  'uk',
  'ja',
  'ko',
  'zh-Hans',
  'zh-Hant',
] as const;
export type Lang = (typeof LANGS)[number];

type PhoneLocale = {
  languageCode: string | null;
  languageScriptCode?: string | null;
  languageRegionCode?: string | null;
};

/** The first of the phone's languages the app speaks; English when none. */
export function pickLang(locales: PhoneLocale[]): Lang {
  for (const l of locales) {
    const code = l.languageCode?.toLowerCase();
    if (code === 'zh') {
      const traditional =
        l.languageScriptCode === 'Hant' ||
        (!l.languageScriptCode && ['TW', 'HK', 'MO'].includes(l.languageRegionCode ?? ''));
      return traditional ? 'zh-Hant' : 'zh-Hans';
    }
    if (code === 'pt') return 'pt-BR';
    if (code === 'no' || code === 'nn' || code === 'nb') return 'nb';
    const known = LANGS.find((x) => x === code);
    if (known) return known;
  }
  return 'en';
}
