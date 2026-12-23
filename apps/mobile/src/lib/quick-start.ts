import { router } from 'expo-router';

import type { FoodItem, Product } from '@dinnershelf/shared';

import { takePhoto, type PickedImage } from '@/lib/photos';

/** What a meal in Quick add begins with, when it comes from the camera or the scanner. */
export type QuickStart =
  | { kind: 'food'; food: FoodItem }
  /** A plate, counted at once. */
  | { kind: 'photo'; photo: PickedImage }
  /** Type the numbers in. */
  | { kind: 'own' };

let waiting: QuickStart | null = null;

/** Quick add picks it up when it opens. */
export function takeStart(): QuickStart | null {
  const s = waiting;
  waiting = null;
  return s;
}

/** The camera first, on its own; Quick add opens with the photo once it is taken. */
export async function snapMeal() {
  const photo = await takePhoto();
  if (!photo) return;
  waiting = { kind: 'photo', photo };
  router.push('/meals/quick');
}

let deliver: ((s: QuickStart) => void) | null = null;

/** The scanner on its own: what it finds starts a new meal. From Quick add, `onDone` puts it into that one. */
export function openScan(onDone?: (s: QuickStart) => void) {
  deliver = onDone ?? null;
  router.push('/meals/scan');
}

export function finishScan(s: QuickStart) {
  const to = deliver;
  deliver = null;
  if (to) {
    router.back();
    to(s);
  } else {
    waiting = s;
    router.replace('/meals/quick');
  }
}

/** What "Add this pack" starts from: a code nobody knows, or a product whose numbers are off. */
export type NewPack = { code: string; name?: string; product?: Product; onSaved: (p: Product) => void };
let pack: NewPack | null = null;

export function openNewPack(p: NewPack) {
  pack = p;
  router.push('/meals/pack');
}
export const currentPack = () => pack;
