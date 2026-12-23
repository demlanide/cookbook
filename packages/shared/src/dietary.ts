import { ingredientsInStep } from './cook';
import { knownName, type Ingredient } from './recipe';

/**
 * Flags ingredients that clash with the cook's allergies and diet.
 * Keyword matching on ingredient names: it catches the common cases and says so in the UI
 * ("Always check labels"); it is not a guarantee.
 */

export const ALLERGENS = ['peanuts', 'tree_nuts', 'gluten', 'dairy', 'eggs', 'shellfish', 'soy', 'sesame'] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const ALLERGEN_LABEL: Record<Allergen, string> = {
  peanuts: 'Peanuts',
  tree_nuts: 'Tree nuts',
  gluten: 'Gluten',
  dairy: 'Dairy',
  eggs: 'Eggs',
  shellfish: 'Shellfish',
  soy: 'Soy',
  sesame: 'Sesame',
};

export const DIETS = ['vegetarian', 'vegan', 'pescatarian', 'halal', 'kosher'] as const;
export type Diet = (typeof DIETS)[number];

export const DIET_LABEL: Record<Diet, string> = {
  vegetarian: 'Vegetarian',
  vegan: 'Vegan',
  pescatarian: 'Pescatarian',
  halal: 'Halal',
  kosher: 'Kosher',
};

export type DietaryPrefs = { diets: Diet[]; allergies: Allergen[] };

/** A rule: phrases in `safe` are cut out first, then `hit` is looked for in what is left. */
type Rule = { hit: RegExp; safe?: RegExp };

const SHELLFISH: Rule = {
  hit: /\b(shrimps?|prawns?|crabs?|crabmeat|lobsters?|scallops?|mussels?|clams?|oysters?|crawfish|crayfish|langoustines?|scampi|cockles?|whelks?|shellfish|squid|calamari|octopus)\b/,
  safe: /\boyster mushrooms?\b/g,
};

const ALLERGEN_RULES: Record<Allergen, Rule> = {
  peanuts: { hit: /\b(peanuts?|groundnuts?|satay)\b/ },
  tree_nuts: {
    hit: /\b(almonds?|cashews?|walnuts?|pecans?|pistachios?|hazelnuts?|macadamias?|brazil nuts?|pine nuts?|pignoli|praline|marzipan|frangipane|nutella|nuts)\b/,
    safe: /\b(peanuts?|nutmeg|butternut|coconuts?|doughnuts?|donuts?|water chestnuts?|nut[- ]free)\b/g,
  },
  gluten: {
    hit: /\b(wheat|flour|breads?|breadcrumbs?|panko|pasta|spaghetti|penne|fusilli|linguine|fettuccine|rigatoni|macaroni|lasagnas?|lasagne|orzo|couscous|bulgur|barley|rye|spelt|farro|semolina|seitan|noodles?|ramen|udon|soy sauce|teriyaki|hoisin|tortillas?|pitas?|naan|baguettes?|brioche|croutons?|crackers?|pastry|beer|malt|buns?|bagels?|wraps?|gnocchi|dumplings?|oreos?|biscuits?|graham|pretzels?)\b/,
    safe: /\b(rice|almond|coconut|corn|chickpea|gram|buckwheat|oat|tapioca|cassava|potato|gluten[- ]free|gf)\s+(flour|noodles?|pasta|tortillas?|breads?|wraps?)\b|\b(cornflour|corn ?starch|glass noodles?|soba|tamari|rice paper)\b|\bgluten[- ]free\b.*/g,
  },
  dairy: {
    hit: /\b(milk|butter|buttermilk|cheeses?|cheddar|parmesan|parmigiano|pecorino|mozzarella|feta|ricotta|mascarpone|halloumi|gruyere|brie|camembert|gouda|burrata|paneer|cream|creme fraiche|yogh?urt|ghee|whey|kefir|custard|labneh|queso)\b/,
    // "Vegan heavy cream or whipping cream", "coconut whipped cream", "vegan/allergy-free butter".
    safe: /\b(coconut|almond|oat|soy|soya|rice|cashew|hemp|macadamia|pea|plant[- ]based|vegan|dairy[- ]free|non[- ]dairy|allergy[- ]free|nut)(\/[a-z-]+)?\s+([a-z]+\s+){0,2}(milk|cream|yogh?urt|butter|cheeses?|parmesan|mozzarella|ricotta|feta)\b(\s+or\s+([a-z]+\s+){0,2}(milk|cream|yogh?urt|butter|cheeses?))?|\b(peanut|almond|cashew|nut|apple|cocoa|shea|seed|sunflower)\s+butter\b|\bbutternut\b|\bbutter (beans?|lettuce)\b|\bcream of tartar\b|\bdairy[- ]free\b.*/g,
  },
  eggs: {
    hit: /\b(eggs?|yolks?|egg whites?|mayo|mayonnaise|aioli|meringue|custard|hollandaise|brioche)\b/,
    safe: /\b(eggplants?|egg[- ]free|egg (replacer|substitute)s?|(flax|chia|vegan|just) eggs?|vegan (mayo|mayonnaise))\b/g,
  },
  shellfish: SHELLFISH,
  soy: { hit: /\b(soy|soya|soybeans?|tofu|edamame|miso|tempeh|tamari|natto|shoyu|teriyaki|hoisin)\b/ },
  sesame: { hit: /\b(sesame|tahini|furikake|za'?atar|halva|halvah|gomasio)\b/ },
};

const VEGGIE_SAFE =
  /\b(vegan|vegetarian|plant[- ]based|meatless|veggie|meat[- ]free)\s+[a-z]+(\s+[a-z]+)?|\b(cauliflower|mushroom|tofu|celeriac|jackfruit|seitan|eggplant|cabbage) (steaks?|wings?|jerky|bacon|ribs?)\b|\bgoat'?s? (cheese|milk|curd|yogh?urt|butter|feta)\b/g;

const MEAT: Rule = {
  hit: /\b(chicken|beef|boeuf|pork|bacon|ham|lamb|mutton|turkey|veal|duck|goose|venison|rabbit|quail|pheasant|bison|goat|sausages?|chorizo|salami|pepperoni|prosciutto|pancetta|guanciale|kielbasa|andouille|mortadella|soppressata|bresaola|speck|n'?duja|merguez|mince|steaks?|ribs?|ribeye|rib[- ]eye|sirloin|tenderloin|filet mignon|flank|chuck|short rib|shank|brisket|oxtail|meatballs?|drumsticks?|thighs?|wings?|giblets|liver|tripe|bone marrow|gelatine?|lard|tallow|suet|schmaltz|drippings?|birria|carnitas|pastrami|corned|jerky|hot dogs?|bratwurst|bone broth)\b/,
  safe: VEGGIE_SAFE,
};

const FISH: Rule = {
  hit: /\b(fish|salmon|lox|gravlax|tuna|cod|haddock|halibut|tilapia|trout|char|mackerel|sardines?|anchov(y|ies)|sea bass|bass|branzino|bream|monkfish|hake|turbot|sole|plaice|perch|pike|carp|eel|barramundi|grouper|snapper|swordfish|mahi|pollock|herring|kippers?|catfish|caviar|roe|ikura|bottarga|bonito|katsuobushi|dashi|worcestershire)\b/,
  safe: VEGGIE_SAFE,
};

const ANIMAL_EXTRAS: Rule = { hit: /\b(honey|gelatine?)\b/ };

const PORK_ETC: Rule = {
  hit: /\b(pork|bacon|ham|prosciutto|pancetta|guanciale|chorizo|salami|pepperoni|lard|gelatine?)\b/,
  safe: VEGGIE_SAFE,
};

const ALCOHOL: Rule = {
  hit: /\b(wine|beer|rum|brandy|bourbon|whiske?y|vodka|gin|tequila|sake|mirin|liqueur|sherry|marsala|cognac|vermouth|kirsch)\b/,
  safe: /\b(wine vinegar|non[- ]alcoholic \w+|alcohol[- ]free \w+)\b/g,
};

const DIET_RULES: Record<Diet, Rule[]> = {
  vegetarian: [MEAT, FISH, SHELLFISH],
  vegan: [MEAT, FISH, SHELLFISH, ALLERGEN_RULES.dairy, ALLERGEN_RULES.eggs, ANIMAL_EXTRAS],
  pescatarian: [MEAT],
  halal: [PORK_ETC, ALCOHOL],
  kosher: [PORK_ETC, SHELLFISH],
};

function clean(text: string): string {
  return text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'");
}

/**
 * "Flour (egg mix)", "Kala namak (divided, hollandaise)": a note naming which part of the recipe the
 * ingredient goes into isn't what it is. Notes that describe the ingredient itself ("bacon fat",
 * "chicken or vegetable") stay and are checked.
 */
const PART_NOTE_ALT = /\(\s*(optional,?\s*)?(or|for)\b[^)]*\)/g;
const PART_NOTE =
  /\(\s*(divided,?\s*)?(for (the )?)?[a-z' -]*\b(mix|sauce|dressing|marinade|topping|filling|glaze|crust|batter|dough|base|garnish|frosting|icing|hollandaise|custard|meringue|mayo|aioli|wash|layer|streusel|crumble|syrup|brine)\s*\)/g;

function matches(rule: Rule, text: string): boolean {
  // A swap or a use in brackets ("or honey", "for garnish") isn't the ingredient itself.
  let t = clean(text).replace(PART_NOTE_ALT, ' ').replace(PART_NOTE, ' ');
  if (rule.safe) t = t.replace(rule.safe, ' ');
  return rule.hit.test(t);
}

export type Conflict = {
  kind: 'allergy' | 'diet';
  id: Allergen | Diet | 'meat_and_dairy';
  /** "Sesame", "Vegetarian". */
  label: string;
  /** Ingredient names that triggered it, as written in the recipe. */
  ingredients: string[];
};

/** Everything in a recipe that clashes with the cook's prefs, allergies first. */
export function findConflicts(ingredients: Ingredient[], prefs: DietaryPrefs): Conflict[] {
  const out: Conflict[] = [];
  /** Looked up in English, named as the recipe writes them. */
  const named = (hit: (n: string) => boolean) => ingredients.filter((i) => hit(knownName(i))).map((i) => i.name);
  for (const a of prefs.allergies) {
    const hits = named((n) => matches(ALLERGEN_RULES[a], n));
    if (hits.length) out.push({ kind: 'allergy', id: a, label: ALLERGEN_LABEL[a], ingredients: hits });
  }
  for (const d of prefs.diets) {
    const hits = named((n) => DIET_RULES[d].some((r) => matches(r, n)));
    if (hits.length) out.push({ kind: 'diet', id: d, label: DIET_LABEL[d], ingredients: hits });
    if (d === 'kosher' && !hits.length) {
      const meat = named((n) => matches(MEAT, n) && !matches(PORK_ETC, n));
      const dairy = named((n) => matches(ALLERGEN_RULES.dairy, n));
      if (meat.length && dairy.length) {
        out.push({ kind: 'diet', id: 'meat_and_dairy', label: 'Kosher', ingredients: [...meat, ...dairy] });
      }
    }
  }
  return out;
}

const listing = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;

/** Headline and detail for the warning card on a recipe. Null when nothing clashes. */
export function conflictSummary(conflicts: Conflict[]): { title: string; detail: string } | null {
  if (!conflicts.length) return null;
  const allergies = conflicts.filter((c) => c.kind === 'allergy');
  const diets = conflicts.filter((c) => c.kind === 'diet');
  const where = [...new Set(conflicts.flatMap((c) => c.ingredients.map((n) => n.split(',')[0].trim())))];
  const title = allergies.length
    ? `Contains ${listing(allergies.map((c) => c.label.toLowerCase()))}, on your avoid list`
    : diets[0].id === 'meat_and_dairy'
      ? 'Mixes meat and dairy'
      : `Doesn’t fit your ${listing(diets.map((c) => c.label.toLowerCase()))} diet`;
  const also = allergies.length && diets.length ? ` Also not ${listing(diets.map((c) => c.label.toLowerCase()))}.` : '';
  return { title, detail: `In ${listing(where.map((n) => n.toLowerCase()))}.${also} Always check labels.` };
}

/** Warning line for one cook-mode step, naming the ingredient it uses. */
export function stepWarning(step: string, ingredients: Ingredient[], prefs: DietaryPrefs): string | null {
  const used = ingredientsInStep(step, ingredients);
  const conflicts = findConflicts(used, prefs);
  if (!conflicts.length) return null;
  const first = conflicts[0];
  const name = first.ingredients[0].split(',')[0].trim();
  const Name = name.charAt(0).toUpperCase() + name.slice(1);
  if (first.kind === 'allergy') return `${Name} is on your avoid list. Check for a swap.`;
  if (first.id === 'meat_and_dairy') return `${Name}: this step mixes meat and dairy.`;
  return `${Name} doesn’t fit your ${first.label.toLowerCase()} diet.`;
}
