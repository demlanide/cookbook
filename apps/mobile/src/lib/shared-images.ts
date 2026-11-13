import type { PickedImage } from './photos';

/**
 * Screenshots another app shared to Dinner Shelf (Android's Share menu), waiting for the import
 * screen to pick them up. Kept until the import screen takes them.
 */
let pending: PickedImage[] = [];

export function offerSharedImages(images: PickedImage[]) {
  pending = images;
}

/** What was shared, without clearing it (React may run an initializer twice). */
export const peekSharedImages = () => pending;

export function clearSharedImages() {
  pending = [];
}
