import type { PickedImage } from './photos';

/**
 * Screenshots shared into Dinner Shelf from Photos or another app, waiting for the import screen.
 * Kept in memory: the share extension already copied the files into the app's container.
 */
let pending: PickedImage[] = [];

export function setSharedImages(images: PickedImage[]) {
  pending = images;
}

/** Read without clearing, so a re-render reads the same list; the next share replaces it. */
export function peekSharedImages(): PickedImage[] {
  return pending;
}
