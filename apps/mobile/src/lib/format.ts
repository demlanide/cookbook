import { ingredientAmount as amountText, SOURCE_LABEL, type Recipe } from '@dinnershelf/shared';
import { Platform } from 'react-native';

import { count, formOf, num, t, tn } from '@/i18n';

/**
 * The design sets the end of a title in italics: "Crispy Gochujang *Salmon Bowl*".
 * Long titles get the last two words, short ones the last word, one-word titles stay roman.
 */
export function splitTitle(title: string): [head: string, tail: string] {
  const words = title.trim().split(/\s+/);
  if (words.length < 2) return [title, ''];
  const n = words.length >= 4 ? 2 : 1;
  return [words.slice(0, -n).join(' ') + ' ', words.slice(-n).join(' ')];
}

/** "25 min · 540 kcal", skipping whatever is unknown. A taken-down copy says so instead. */
export function recipeMeta(r: Recipe): string {
  if (r.removedAt) return t('Removed by the creator');
  const parts: string[] = [];
  if (r.totalMinutes) parts.push(t('{n} min', { n: r.totalMinutes }));
  if (r.nutrition) parts.push(t('{n} kcal', { n: num(Math.round(r.nutrition.kcal)) }));
  return parts.join(' · ');
}

export function sourceLabel(r: Recipe): string {
  // Not typed by anyone: "Written by AI".
  if (r.source.platform === 'manual' && r.source.author) return t(r.source.author);
  return t(SOURCE_LABEL[r.source.platform]);
}

/** "Weeknight", "Weeknight & High protein", "3 collections" — or "Library" for none. */
export function collectionsLabel(names: string[]): string {
  if (names.length === 0) return t('Library');
  if (names.length === 1) return names[0];
  if (names.length === 2) return t('{a} & {b}', { a: names[0], b: names[1] });
  return tn(names.length, '{n} collection', '{n} collections');
}

/** "Save to Weeknight", "Save to 3 collections", "Save to Library". */
export function saveToLabel(names: string[]): string {
  if (names.length === 0) return t('Save to Library');
  if (names.length === 1) return t('Save to {name}', { name: names[0] });
  if (names.length === 2) return t('Save to {a} & {b}', { a: names[0], b: names[1] });
  return tn(names.length, 'Save to {n} collection', 'Save to {n} collections');
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** What to call the device in copy: "iPhone" on iOS, "phone" on Android. */
export const PHONE = Platform.OS === 'ios' ? 'iPhone' : 'phone';

/** "1½ cup" as the shared package writes it; "to taste" is the one amount every import says in English. */
export function ingredientAmount(...args: Parameters<typeof amountText>): string {
  const text = amountText(...args);
  return /^to taste$/i.test(text.trim()) ? t('to taste') : text;
}

/** "1.1M views" */
export const views = (n: number) => tn(formOf(n), '{n} view', '{n} views', { n: count(n) });
