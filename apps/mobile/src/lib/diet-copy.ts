import {
  ALLERGEN_LABEL,
  DIET_LABEL,
  findConflicts,
  ingredientsInStep,
  type Allergen,
  type Conflict,
  type Diet,
  type DietaryPrefs,
  type Ingredient,
} from '@dinnershelf/shared';

import { commas, gap, inSentence, t } from '@/i18n';

/** "a, b and c" */
const listing = (xs: string[]) =>
  xs.length <= 1
    ? (xs[0] ?? '')
    : t('{list} and {last}', { list: commas(xs.slice(0, -1)), last: xs[xs.length - 1] });

/** The label as it reads inside a sentence. */
const inline = (c: Conflict) =>
  c.kind === 'allergy' ? t(ALLERGEN_LABEL[c.id as Allergen].toLowerCase()) : t(c.label.toLowerCase());

/** Headline and detail for the warning card on a recipe. Null when nothing clashes. */
export function conflictSummary(conflicts: Conflict[]): { title: string; detail: string } | null {
  if (!conflicts.length) return null;
  const allergies = conflicts.filter((c) => c.kind === 'allergy');
  const diets = conflicts.filter((c) => c.kind === 'diet');
  const where = [...new Set(conflicts.flatMap((c) => c.ingredients.map((n) => n.split(',')[0].trim())))];
  const title = allergies.length
    ? t('Contains {allergens}, on your avoid list', { allergens: listing(allergies.map(inline)) })
    : diets[0].id === 'meat_and_dairy'
      ? t('Mixes meat and dairy')
      : t('Doesn’t fit your {diets} diet', { diets: listing(diets.map(inline)) });
  const detail = [t('In {ingredients}.', { ingredients: listing(where.map(inSentence)) })];
  if (allergies.length && diets.length) detail.push(t('Also not {diets}.', { diets: listing(diets.map(inline)) }));
  detail.push(t('Always check labels.'));
  return { title, detail: detail.join(gap) };
}

/** Warning line for one cook-mode step, naming the ingredient it uses. */
export function stepWarning(step: string, ingredients: Ingredient[], prefs: DietaryPrefs): string | null {
  const conflicts = findConflicts(ingredientsInStep(step, ingredients), prefs);
  if (!conflicts.length) return null;
  const first = conflicts[0];
  const name = first.ingredients[0].split(',')[0].trim();
  const ingredient = name.charAt(0).toUpperCase() + name.slice(1);
  if (first.kind === 'allergy') return t('{ingredient} is on your avoid list. Check for a swap.', { ingredient });
  if (first.id === 'meat_and_dairy') return t('{ingredient}: this step mixes meat and dairy.', { ingredient });
  return t('{ingredient} doesn’t fit your {diets} diet.', {
    ingredient,
    diets: t(DIET_LABEL[first.id as Diet].toLowerCase()),
  });
}
