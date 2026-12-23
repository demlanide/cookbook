import { z } from 'zod';

/** Where a recipe came from. Drives the small uppercase source label on cards. */
export const SourcePlatform = z.enum([
  'tiktok',
  'instagram',
  'youtube',
  'pinterest',
  'website',
  'screenshot',
  'cookbook',
  'manual',
]);
export type SourcePlatform = z.infer<typeof SourcePlatform>;

export const SOURCE_LABEL: Record<SourcePlatform, string> = {
  tiktok: 'TikTok',
  instagram: 'Instagram',
  youtube: 'YouTube',
  pinterest: 'Pinterest',
  website: 'Website',
  screenshot: 'Screenshot',
  cookbook: 'Cookbook',
  manual: 'Typed in',
};

export const RecipeSource = z.object({
  platform: SourcePlatform,
  url: z.url().nullable(),
  /** Creator handle or site name, e.g. "@cookwithmaya". */
  author: z.string().nullable(),
  /** The page the recipe was read from, when that isn't the post itself: a video whose caption links to the creator's site. */
  recipeUrl: z.url().nullable().optional(),
});
export type RecipeSource = z.infer<typeof RecipeSource>;

export const Ingredient = z.object({
  name: z.string().min(1),
  /** Amount for the recipe's base servings. Null for "to taste", "a pinch", etc. */
  quantity: z.number().positive().nullable(),
  /** Unit text shown after the amount, e.g. "cup", "tbsp", "× 150 g". Empty when countable. */
  unit: z.string(),
  /** The source gave no amount, so this one is our estimate; shown as "≈ 600 g". */
  estimated: z.boolean().optional(),
  /**
   * The English name, when the recipe is in another language. Never shown: allergens, aisles and staples
   * are looked up by it.
   */
  en: z.string().optional(),
});
export type Ingredient = z.infer<typeof Ingredient>;

/** The name to look an ingredient up by. */
export const knownName = (i: Pick<Ingredient, 'name' | 'en'>): string => i.en || i.name;

export const Step = z.object({
  text: z.string().min(1),
  /** Built-in timer for cook mode. */
  timerSeconds: z.number().int().positive().nullable(),
  timerLabel: z.string().nullable(),
});
export type Step = z.infer<typeof Step>;

/** Nutrition per serving. Estimates, never medical advice. */
export const Nutrition = z.object({
  kcal: z.number().nonnegative(),
  protein: z.number().nonnegative(),
  carbs: z.number().nonnegative(),
  fat: z.number().nonnegative(),
  fiber: z.number().nonnegative().nullable(),
  sodium: z.number().nonnegative().nullable(),
});
export type Nutrition = z.infer<typeof Nutrition>;

/** The recipe content itself: what an import produces and what the editor changes. */
export const RecipeDraft = z.object({
  title: z.string().min(1),
  source: RecipeSource,
  totalMinutes: z.number().int().positive().nullable(),
  servings: z.number().int().positive(),
  ingredients: z.array(Ingredient),
  steps: z.array(Step),
  nutrition: Nutrition.nullable(),
});
export type RecipeDraft = z.infer<typeof RecipeDraft>;

/** A saved recipe in the user's library. */
export type Recipe = RecipeDraft & {
  id: string;
  /** Placeholder color used until there is a photo. */
  tone: string;
  imageUri: string | null;
  notes: string;
  cookedCount: number;
  lastCookedAt: string | null;
  createdAt: string;
  updatedAt: string;
  collectionIds: string[];
  /**
   * The shared recipe this copy came from ("rcp_…"), when imported from a public link or Discover.
   * Newer versions of it (re-parse, credit fix) reach this copy for the fields the cook hasn't changed.
   */
  rcpId?: string | null;
  /**
   * When the creator had the shared recipe taken down: the copy keeps only its title, credit and
   * link, and says it was removed at the creator's request.
   */
  removedAt?: string | null;
};

export type Collection = {
  id: string;
  name: string;
  tone: string;
  pinned: boolean;
  createdAt: string;
};

export const TONES = ['#C98F6B', '#D8B79A', '#8E9A7E', '#B5A07F', '#C7A28C', '#A9B3B8'] as const;

/** Stable placeholder color for a recipe or collection, derived from its id. */
export function toneFor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return TONES[h % TONES.length];
}
