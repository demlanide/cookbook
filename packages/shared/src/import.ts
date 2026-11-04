import type { RecipeDraft } from './recipe';

/** Why an import did not produce a recipe. Each maps to its own copy on the error screen. */
export type ImportErrorCode =
  'invalid_link' | 'no_recipe' | 'private' | 'not_found' | 'unsupported' | 'too_long' | 'failed' | 'limit';

/** How the recipe was found; the cheaper the better. */
export type ImportVia = 'page' | 'caption' | 'linked_page' | 'video' | 'images';

/** Body of POST /import. */
export type ImportResponse =
  | {
      ok: true;
      draft: RecipeDraft;
      thumbnailUrl: string | null;
      via: ImportVia;
      /** Public numbers about the post, for Discover. */
      stats?: { viewCount: number | null; postedAt: string | null };
    }
  | {
      ok: false;
      error: ImportErrorCode;
      message: string;
      /** With error 'limit': when the free imports come back. */
      resetsAt?: string;
      limit?: number;
    };
