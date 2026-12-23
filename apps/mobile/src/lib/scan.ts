import { router } from 'expo-router';

import type { FoodItem } from '@dinnershelf/shared';

type Scan = {
  onFood: (food: FoodItem) => void;
  /** The pack isn't known: photograph its label instead. */
  onPhoto: () => void;
  /** Or type its numbers in. */
  onOwn: () => void;
};

let scan: Scan | null = null;

/** Opens the barcode scanner; the screen underneath gets what was found. */
export function openScan(s: Scan) {
  scan = s;
  router.push('/meals/scan');
}
export const currentScan = () => scan;
