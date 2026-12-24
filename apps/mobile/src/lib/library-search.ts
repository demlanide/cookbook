import {
  byCompleteness,
  commonIngredients as common,
  matchIngredients,
  norm,
  type Collection,
  type PantryMatch,
  type Recipe,
} from '@dinnershelf/shared';

import { inSentence, lang } from '@/i18n';

export { hasIngredient, norm } from '@dinnershelf/shared';

/**
 * Recipes matching every word of the query in the title, an ingredient, the creator or a
 * collection name. Title matches come first; otherwise newest first, as in the Library.
 */
export function searchText(recipes: Recipe[], collections: Collection[], query: string): Recipe[] {
  const words = norm(query).split(' ').filter(Boolean);
  if (words.length === 0) return recipes;
  const names = new Map(collections.map((c) => [c.id, norm(c.name)]));
  const scored: [Recipe, number][] = [];
  for (const r of recipes) {
    const title = norm(r.title);
    const rest = [
      ...r.ingredients.map((i) => norm(i.en ? `${i.name} ${i.en}` : i.name)),
      norm(r.source.author ?? ''),
      ...r.collectionIds.map((id) => names.get(id) ?? ''),
    ].join(' | ');
    if (!words.every((w) => title.includes(w) || rest.includes(w))) continue;
    scored.push([r, words.filter((w) => title.includes(w)).length]);
  }
  // Stable sort keeps newest-first within the same score.
  return scored.sort((a, b) => b[1] - a[1]).map(([r]) => r);
}

export type PantryHit = PantryMatch & { recipe: Recipe };

/**
 * "Use what I have": recipes using at least one of the ingredients, closest to complete first.
 * Salt, oil, water and the like don't count either way.
 */
export function searchByIngredients(recipes: Recipe[], have: string[]): PantryHit[] {
  const hits: PantryHit[] = [];
  for (const recipe of recipes) {
    const m = matchIngredients(recipe.ingredients, have);
    if (m) hits.push({ ...m, missing: m.missing.map(inSentence), recipe });
  }
  return hits.sort(byCompleteness);
}

/** Ingredients worth offering as one-tap chips: the ones that show up most in this library. */
export function commonIngredients(recipes: Recipe[], limit = 10): string[] {
  return common(
    recipes.map((r) => r.ingredients),
    limit,
    lang === 'en',
  );
}
