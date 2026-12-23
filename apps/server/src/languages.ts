import type { Context } from 'hono';

import emails from './email-texts.json';

/** The app's languages (apps/mobile/src/i18n/languages.ts), by the name the model knows them by. */
const NAMES: Record<string, string> = {
  en: 'English',
  es: 'Spanish',
  'pt-BR': 'Brazilian Portuguese',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  nl: 'Dutch',
  sv: 'Swedish',
  da: 'Danish',
  nb: 'Norwegian Bokmål',
  fi: 'Finnish',
  pl: 'Polish',
  cs: 'Czech',
  tr: 'Turkish',
  ru: 'Russian',
  uk: 'Ukrainian',
  ja: 'Japanese',
  ko: 'Korean',
  'zh-Hans': 'Simplified Chinese',
  'zh-Hant': 'Traditional Chinese (Taiwan)',
};

/** The language the app is in, which it sends with every request; null from older versions. */
export function appLanguage(c: Context): string | null {
  const lang = c.req.header('x-ds-lang');
  return lang && Object.hasOwn(NAMES, lang) ? lang : null;
}

/** For prompts: what to answer in when the person's own words don't show it, as with a photo. */
export const languageNote = (lang?: string | null) =>
  lang && NAMES[lang] ? `The app is in ${NAMES[lang]}: use it unless the person writes in another language.` : '';

/** [subject, line, line] of the sign-in email. */
export const signInTexts = (lang?: string | null): string[] =>
  (emails as Record<string, string[]>)[lang ?? 'en'] ?? emails.en;
