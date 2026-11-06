import type { Collection, Recipe } from '@ladle/shared';

/** Lower case, no accents, single spaces: "Crème Fraîche " → "creme fraiche". */
export function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Everyone has these; they never decide what you can cook. */
const PANTRY = new Set([
  'salt',
  'pepper',
  'black pepper',
  'salt and pepper',
  'kosher salt',
  'sea salt',
  'water',
  'oil',
  'olive oil',
  'vegetable oil',
  'neutral oil',
  'cooking spray',
  'sugar',
  'ice',
]);

/** "2 cloves garlic, minced (optional)" style names → "garlic"-ish core text. */
function core(name: string): string {
  return norm(name.replace(/\(.*?\)/g, '').split(',')[0]);
}

function isPantry(name: string): boolean {
  return PANTRY.has(core(name));
}

/** "eggs" → "egg", "tomatoes" → "tomato", so singular and plural meet. */
const stem = (w: string) => w.replace(/(oes|es|s)$/, (m) => (m === 'oes' ? 'o' : ''));

/**
 * Whether an ingredient is something the person has: "lemon" matches "Lemons, juiced" and
 * "Lemon zest", "egg" matches "Eggs", but "pea" doesn't match "Chickpeas".
 */
export function hasIngredient(name: string, have: string): boolean {
  const h = norm(have);
  if (!h) return false;
  const n = norm(name);
  if (h.includes(' ')) return n.includes(h);
  const want = stem(h);
  return n.split(/[\s,.;:()/&+'’"*-]+/).some((w) => w && stem(w) === want);
}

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
      ...r.ingredients.map((i) => norm(i.name)),
      norm(r.source.author ?? ''),
      ...r.collectionIds.map((id) => names.get(id) ?? ''),
    ].join(' | ');
    if (!words.every((w) => title.includes(w) || rest.includes(w))) continue;
    scored.push([r, words.filter((w) => title.includes(w)).length]);
  }
  // Stable sort keeps newest-first within the same score.
  return scored.sort((a, b) => b[1] - a[1]).map(([r]) => r);
}

export type PantryHit = { recipe: Recipe; have: number; total: number; missing: string[] };

/**
 * "Use what I have": recipes using at least one of the ingredients, closest to complete first.
 * Salt, oil, water and the like don't count either way.
 */
export function searchByIngredients(recipes: Recipe[], have: string[]): PantryHit[] {
  if (have.length === 0) return [];
  const hits: PantryHit[] = [];
  for (const recipe of recipes) {
    const needed = recipe.ingredients.filter((i) => !isPantry(i.name));
    if (needed.length === 0) continue;
    const missing: string[] = [];
    let n = 0;
    for (const i of needed) {
      if (have.some((h) => hasIngredient(i.name, h))) n++;
      else missing.push(core(i.name));
    }
    if (n > 0) hits.push({ recipe, have: n, total: needed.length, missing });
  }
  return hits.sort((a, b) => b.have / b.total - a.have / a.total || a.missing.length - b.missing.length);
}

/** Ingredients worth offering as one-tap chips: the ones that show up most in this library. */
export function commonIngredients(recipes: Recipe[], limit = 10): string[] {
  const counts = new Map<string, number>();
  for (const r of recipes) {
    const seen = new Set<string>();
    for (const i of r.ingredients) {
      const c = core(i.name);
      // Long names ("boneless skinless chicken thighs") make poor chips; their last word is the food.
      const word = c.split(' ').length > 2 ? c.split(' ').slice(-1)[0] : c;
      if (!word || word.length < 3 || PANTRY.has(word) || seen.has(word)) continue;
      seen.add(word);
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, n]) => n >= 2 || recipes.length < 6)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([w]) => w);
}
