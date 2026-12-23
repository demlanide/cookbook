import { findStepTimer, parseAmount, type Ingredient, type RecipeDraft, type Step } from '@dinnershelf/shared';

export type EditorFields = {
  title: string;
  minutes: string;
  servings: number;
  /**
   * `estimated` stays only while the amount is the one we guessed at import. `known` is the ingredient as it
   * was, to keep its English name while the name is unchanged.
   */
  ingredients: { amount: string; name: string; estimated?: boolean; known?: Ingredient }[];
  /** `original` is the step as it was imported or saved, to keep its timer when the text is unchanged. */
  steps: { text: string; original: Step | null }[];
  sourceUrl: string;
};

/**
 * Turns what's in the editor into a recipe. Blank rows are dropped, amounts are parsed,
 * and steps get a timer from their text ("bake 20 min") unless they kept the imported one.
 * Nutrition is carried over from `base`; the caller replaces it when it recalculates.
 */
export function buildDraft(
  f: EditorFields,
  base: RecipeDraft,
): { ok: true; draft: RecipeDraft } | { ok: false; error: string } {
  const title = f.title.trim();
  const ingredients: Ingredient[] = f.ingredients
    .filter((r) => r.name.trim())
    .map((r) => {
      const amount = parseAmount(r.amount);
      return {
        name: r.name.trim(),
        ...amount,
        ...(r.estimated && amount.quantity ? { estimated: true } : {}),
        ...(r.known?.en && r.known.name === r.name.trim() ? { en: r.known.en } : {}),
      };
    });
  const steps: Step[] = f.steps
    .filter((r) => r.text.trim())
    .map((r) => {
      const text = r.text.trim();
      if (r.original && r.original.text === text) return r.original;
      return { text, timerSeconds: findStepTimer(text), timerLabel: null };
    });

  if (!title) return { ok: false, error: 'Give the recipe a name.' };
  if (ingredients.length === 0 && steps.length === 0)
    return { ok: false, error: 'Add at least one ingredient or step.' };

  const mins = Number.parseInt(f.minutes, 10);
  const url = f.sourceUrl.trim();
  return {
    ok: true,
    draft: {
      title,
      source: { ...base.source, url: url ? (/^https?:\/\//i.test(url) ? url : `https://${url}`) : null },
      totalMinutes: Number.isFinite(mins) && mins > 0 ? mins : null,
      servings: f.servings,
      ingredients,
      steps,
      nutrition: base.nutrition,
    },
  };
}
