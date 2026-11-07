import type { RecipeDraft } from '@dinnershelf/shared';

/**
 * Hands a recipe read by the server to the editor screen without squeezing it into route
 * params. Lives only in memory: if the app restarts, the review starts over.
 */
export type PendingDraft = {
  draft: RecipeDraft;
  /** Local file to use as the cover, e.g. the first screenshot or the cookbook photo. */
  coverUri: string | null;
  collectionIds: string[];
};

const drafts = new Map<string, PendingDraft>();
let next = 0;

export function putDraft(d: PendingDraft): string {
  const key = String(++next);
  drafts.set(key, d);
  return key;
}

export function getDraft(key: string | undefined): PendingDraft | null {
  return key ? (drafts.get(key) ?? null) : null;
}

export function dropDraft(key: string | undefined) {
  if (key) drafts.delete(key);
}
