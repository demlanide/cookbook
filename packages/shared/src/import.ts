import type { Ingredient, Nutrition, RecipeDraft, Step } from './recipe';

/** Why an import did not produce a recipe. Each maps to its own copy on the error screen. */
export type ImportErrorCode =
  | 'invalid_link'
  | 'no_recipe'
  | 'private'
  | 'not_found'
  | 'unsupported'
  | 'too_long'
  | 'failed'
  | 'limit'
  /** The creator asked us not to save this recipe. */
  | 'removed';

/** How the recipe was found; the cheaper the better. */
/** How the recipe was read; 'known' means someone brought the same post before and it was kept. */
export type ImportVia = 'page' | 'caption' | 'linked_page' | 'video' | 'images' | 'known';

/** Body of POST /import. */
export type ImportResponse =
  | {
      ok: true;
      draft: RecipeDraft;
      thumbnailUrl: string | null;
      via: ImportVia;
      /** Public numbers about the post, for Discover. */
      stats?: { viewCount: number | null; postedAt: string | null };
      /**
       * The shared recipe this copy comes from: phones keep its id and version and pick up newer
       * versions (re-parse, credit fix) for the fields the cook hasn't changed.
       */
      shared?: { rcpId: string; version: number };
    }
  | {
      ok: false;
      error: ImportErrorCode;
      message: string;
      /** With error 'limit': when the free imports come back. */
      resetsAt?: string;
      limit?: number;
    };

/** A newer version of a shared recipe, for the phones keeping a copy (POST /v1/recipes/updates). */
export type SharedRecipeUpdate = {
  rcpId: string;
  /** Set when the recipe was merged into another: follow this id from now on. */
  movedTo?: string;
  version: number;
  status: string;
  title: string;
  servings: number;
  totalMinutes: number | null;
  ingredients: Ingredient[];
  steps: Step[];
  nutrition: Nutrition | null;
  /** Who it's credited to, after any correction by the creator. */
  author: string | null;
  sourceUrl: string;
};

/**
 * A link handed to the server to read on its own: the phone can close and pick the result up later.
 * `result` is there once `status` is "done" (a recipe, or why there isn't one).
 */
export type ImportJob = { id: string; status: 'queued' | 'reading' | 'done'; result?: ImportResponse };
