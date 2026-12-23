import { SOURCE_LABEL, type Recipe } from '@dinnershelf/shared';
import { Platform } from 'react-native';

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
  if (r.removedAt) return 'Removed by the creator';
  const parts: string[] = [];
  if (r.totalMinutes) parts.push(`${r.totalMinutes} min`);
  if (r.nutrition) parts.push(`${Math.round(r.nutrition.kcal)} kcal`);
  return parts.join(' · ');
}

export function sourceLabel(r: Recipe): string {
  // Not typed by anyone: "Written by AI".
  if (r.source.platform === 'manual' && r.source.author) return r.source.author;
  return SOURCE_LABEL[r.source.platform];
}

/** "Weeknight", "Weeknight & High protein", "3 collections" — or "Library" for none. */
export function collectionsLabel(names: string[]): string {
  if (names.length === 0) return 'Library';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names.length} collections`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** What to call the device in copy: "iPhone" on iOS, "phone" on Android. */
export const PHONE = Platform.OS === 'ios' ? 'iPhone' : 'phone';
