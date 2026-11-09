import type { PantryMatch } from './pantry';
import type { Ingredient, Nutrition, SourcePlatform, Step } from './recipe';

/**
 * Discover is built only from recipes people imported from public posts and pages.
 * Every recipe stays credited to its creator with a link to the original post.
 */

export type DiscoverCard = {
  id: string;
  title: string;
  /** Creator handle ("@pastaqueen") or site name, after any correction by the creator. */
  creator: string | null;
  platform: SourcePlatform;
  sourceUrl: string;
  imageUrl: string | null;
  totalMinutes: number | null;
  kcal: number | null;
  protein: number | null;
  viewCount: number | null;
  saveCount: number;
  /** With "Use what I have": how much of it the person has. */
  match?: PantryMatch;
  /** Inside an Edit, when the cook sent diet/allergies: what clashes ("Contains dairy", "Not vegan"). */
  conflicts?: string[];
};

export type DiscoverRecipe = DiscoverCard & {
  servings: number;
  ingredients: Ingredient[];
  steps: Step[];
  nutrition: Nutrition | null;
  postedAt: string | null;
  /** Where the credit links: the post, or a site the creator asked for. */
  creditUrl: string;
  /** The creator's page with the full recipe, when it was read from there rather than the post. */
  recipeUrl: string | null;
  /** The creator confirmed this is theirs. */
  verified: boolean;
  creatorRecipeCount: number;
  moreFromCreator: DiscoverCard[];
  /** The shared recipe a saved copy follows. */
  rcpId?: string;
  version?: number;
};

export type DiscoverCreator = {
  key: string;
  handle: string;
  platform: SourcePlatform;
  recipeCount: number;
  following: boolean;
};

export type EditSummary = {
  id: string;
  number: number;
  title: string;
  blurb: string;
  recipeCount: number;
  creatorCount: number;
  imageUrl: string | null;
};

export type DiscoverHome = {
  edits: EditSummary[];
  trending: DiscoverCard[];
  quick: DiscoverCard[];
  creators: DiscoverCreator[];
  /** Live recipes per category, so empty categories aren't offered. */
  categoryCounts?: Record<DiscoverCategory, number>;
};

export type EditDetail = EditSummary & { recipes: DiscoverCard[] };

export const DISCOVER_CATEGORIES = ['trending', 'quick', 'high_protein', 'light', 'vegetarian', 'air_fryer'] as const;
export type DiscoverCategory = (typeof DISCOVER_CATEGORIES)[number];

/** Categories worth a pill: those with recipes, plus the one already picked. Unknown counts show all. */
export function visibleCategories(
  counts: Partial<Record<DiscoverCategory, number>> | undefined,
  picked?: DiscoverCategory,
): DiscoverCategory[] {
  return DISCOVER_CATEGORIES.filter((c) => !counts || (counts[c] ?? 0) > 0 || c === picked);
}

export const CATEGORY_LABEL: Record<DiscoverCategory, string> = {
  trending: 'Trending',
  quick: 'Quick',
  high_protein: 'High protein',
  light: 'Under 500 kcal',
  vegetarian: 'Vegetarian',
  air_fryer: 'Air fryer',
};

export const DISCOVER_SORTS = ['views', 'saves', 'quickest'] as const;
export type DiscoverSort = (typeof DISCOVER_SORTS)[number];

export const SORT_LABEL: Record<DiscoverSort, string> = {
  views: 'Most viewed',
  saves: 'Most saved',
  quickest: 'Quickest',
};

export type CreatorRequestAction = 'remove' | 'fix' | 'claim';

/** "2.4M", "960K", "870". */
export function formatCount(n: number): string {
  if (n >= 1_000_000) return `${trim(n / 1_000_000)}M`;
  if (n >= 1_000) return `${trim(n / 1_000)}K`;
  return String(n);
}

const trim = (x: number) => (x >= 100 ? String(Math.round(x)) : String(Math.round(x * 10) / 10));
