import { router } from 'expo-router';

import { addDays, toneFor, type DiscoverCard, type MealSlot, type PlanSlot, type Recipe } from '@dinnershelf/shared';

import { date, t } from '@/i18n';
import { recipeMeta } from '@/lib/format';

/** A meal's name inside a sentence: "Tuesday lunch". */
export const SLOT_INLINE: Record<MealSlot, string> = {
  breakfast: t('breakfast'),
  lunch: t('lunch'),
  snack: t('snack'),
  dinner: t('dinner'),
};

/** "Nov 2 – 8", or "Oct 30 – Nov 5" across months. */
export function weekRange(start: Date): string {
  const end = addDays(start, 6);
  if (start.getMonth() !== end.getMonth())
    return [start, end].map((d) => date(d, { month: 'short', day: 'numeric' })).join(' – ');
  return t('{month} {from} – {to}', {
    month: date(start, { month: 'short' }),
    from: start.getDate(),
    to: end.getDate(),
  });
}

/** A recipe the week can use: from the library, or from Discover and saved only when planned. */
export type PlanItem = {
  key: string;
  title: string;
  kcal: number | null;
  minutes: number | null;
  imageUri: string | null;
  tone: string;
  meta: string;
  /** The post it came from: the same recipe in the library and in Discover share it. */
  url: string | null;
  recipe?: Recipe;
  discoverId?: string;
};

export const fromLibrary = (r: Recipe): PlanItem => ({
  key: r.id,
  title: r.title,
  kcal: r.nutrition?.kcal ?? null,
  minutes: r.totalMinutes,
  imageUri: r.imageUri,
  tone: r.tone,
  meta: recipeMeta(r),
  url: r.source.url ?? null,
  recipe: r,
});

export const fromDiscover = (c: DiscoverCard): PlanItem => ({
  key: c.id,
  title: c.title,
  kcal: c.kcal,
  minutes: c.totalMinutes,
  imageUri: c.imageUrl,
  tone: toneFor(c.id),
  meta: [c.totalMinutes ? t('{n} min', { n: c.totalMinutes }) : '', c.kcal ? t('{n} kcal', { n: c.kcal }) : '']
    .filter(Boolean)
    .join(' · '),
  url: c.sourceUrl,
  discoverId: c.id,
});

type Choice = {
  day: string;
  slot: PlanSlot;
  /** On offer before anything is searched for. */
  items: PlanItem[];
  current: string | undefined;
  /** Days each recipe is on already, by its key. */
  used: Record<string, string[]>;
  onPick: (item: PlanItem) => void;
};

let choice: Choice | null = null;

/** Opens the recipe chooser for one meal of the plan; the plan underneath gets the answer. */
export function openChoice(c: Choice) {
  choice = c;
  router.push('/meals/choose');
}
export const currentChoice = () => choice;
