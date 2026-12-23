import { getLocales } from 'expo-localization';
import { Fragment, type ReactNode } from 'react';

import { catalogs } from './catalogs';
import { translator } from './core';
import { shortCount } from './count';
import { pickLang } from './languages';

/** The language for this run. iOS restarts the app when its language is changed in Settings. */
export const lang = pickLang(getLocales());

/**
 * Every text people read goes through one of these, written in English:
 *   t('Save product'), t('Resets {day}', { day }), tn(n, '{n} recipe', '{n} recipes').
 * `node scripts/i18n.mjs` collects them for the catalogs in locales/ and says what's missing.
 */
export const { t, tn } = translator(lang, catalogs[lang] ?? {});

/** 1,234 the local way. */
export const num = (n: number, digits = 0) => n.toLocaleString(lang, { maximumFractionDigits: digits });

/** A date the local way: date(iso, { month: 'short', day: 'numeric' }). */
export const date = (d: Date | string, opts: Intl.DateTimeFormatOptions) => new Date(d).toLocaleDateString(lang, opts);

/**
 * A text with a part set apart, usually the title's italics: rich(t('How do *you eat?*'), (s) =>
 * <Italic>{s}</Italic>). The stars travel with the words, so a translation can put them elsewhere.
 */
export function rich(text: string, mark: (part: string) => ReactNode): ReactNode {
  return text.split('*').map((part, i) => <Fragment key={i}>{i % 2 ? mark(part) : part}</Fragment>);
}

const unspaced = lang === 'ja' || lang.startsWith('zh');
/** "a, b, c" with the language's own comma. */
export const commas = (items: string[]) => items.join(unspaced ? '、' : ', ');
/** What goes between two sentences: nothing in Japanese and Chinese. */
export const gap = unspaced ? '' : ' ';
/** For a line that opens with a weekday: most languages write those small, a line still starts with a capital. */
export const capital = (s: string) => s.charAt(0).toLocaleUpperCase(lang) + s.slice(1);
/** A name inside a sentence. German keeps its nouns' capitals. */
export const inSentence = (s: string) => (lang === 'de' ? s : s.toLocaleLowerCase(lang));
/** "1.1M", "1,1 млн", "110万": big counts, the short local way. */
export const count = (n: number) => shortCount(n, lang) ?? num(n);
/** The number to choose a word form by: a shortened count takes the form of a round one. */
export const formOf = (n: number) => (shortCount(n, lang) ? 1_000_000 : n);
