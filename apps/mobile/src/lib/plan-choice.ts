import { router } from 'expo-router';

import { toneFor, type DiscoverCard, type PlanSlot, type Recipe } from '@dinnershelf/shared';

import { recipeMeta } from '@/lib/format';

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
  meta: [c.totalMinutes ? `${c.totalMinutes} min` : '', c.kcal ? `${c.kcal} kcal` : ''].filter(Boolean).join(' · '),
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
