import { formatQuantity } from './scale';
import { knownName, type Ingredient } from './recipe';

/**
 * The grocery list: ingredients from planned recipes, merged by name, amounts added up,
 * sorted into aisles, minus what the cook always has at home.
 */

export const AISLES = ['Produce', 'Protein & dairy', 'Pantry', 'Frozen & bakery', 'Other'] as const;
export type Aisle = (typeof AISLES)[number];

/** Pantry staples offered under "Always at home", with what each one covers. */
export const STAPLES: { label: string; test: RegExp }[] = [
  { label: 'Salt', test: /\b(sea |kosher |flaky |table )?salt\b/ },
  { label: 'Black pepper', test: /\bblack pepper(corns?)?\b|^(freshly )?(ground )?pepper$|\bsalt (and|&) pepper\b/ },
  { label: 'Olive oil', test: /\bolive oil\b/ },
  { label: 'Soy sauce', test: /\bsoy sauce\b/ },
  { label: 'Sugar', test: /^(white |granulated |caster |cane )?sugar$/ },
  { label: 'Flour', test: /^(all[- ]purpose |plain |ap )?flour$/ },
  { label: 'Garlic', test: /^garlic( cloves?)?$|^cloves? (of )?garlic$/ },
  { label: 'Rice', test: /^(white |jasmine |basmati |long[- ]grain |short[- ]grain |brown )?rice$/ },
  { label: 'Honey', test: /^(runny |raw )?honey$/ },
  {
    label: 'Spices',
    test: /\b(cumin|paprika|cinnamon|oregano|chil[ei] powder|chil[ei] flakes|red pepper flakes|turmeric|ground coriander|coriander seeds?|garam masala|cayenne|nutmeg|dried thyme|dried basil|dried rosemary|dried parsley|italian seasoning|onion powder|garlic powder|curry powder|bay leaf|bay leaves|allspice|cardamom|cloves|five spice|smoked paprika)\b/,
  },
];

export const DEFAULT_STAPLES = ['Salt', 'Black pepper', 'Olive oil'];

const DESCRIPTORS =
  /\b(fresh(ly)?|large|small|medium|chopped|sliced|diced|minced|grated|finely|roughly|thinly|ripe|boneless|skinless|organic|peeled|crushed|packed|heaped|level|halved|quartered|cubed|shredded|softened|melted|beaten|divided|to taste|optional|about|for serving|for garnish|room temperature)\b/g;

/** Lowercase name without amounts, prep notes or brackets: "Garlic cloves, minced" → "garlic cloves". */
export function groceryName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\(.*?\)/g, ' ')
    .split(/[,;]| - /)[0]
    .replace(DESCRIPTORS, ' ')
    .replace(/[^a-z0-9'&\- ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function singular(w: string): string {
  if (w === 'leaves') return 'leaf';
  if (/ies$/.test(w)) return w.replace(/ies$/, 'y');
  if (/(sh|ch|x|ss|o)es$/.test(w)) return w.slice(0, -2);
  if (/[^su]s$/.test(w)) return w.slice(0, -1);
  return w;
}

// ---------- One food, many names ----------

const HERBS =
  'thyme|rosemary|parsley|cilantro|coriander|basil|thai basil|mint|dill|sage|oregano|tarragon|marjoram|chives|lemongrass';

/**
 * Names that count a piece of something you buy whole: the food, and what the amount then counts.
 * "2 garlic cloves" is garlic, 2 cloves; "2 tbsp lemon juice" is a lemon, 2 tbsp juice.
 * `unit` replaces an empty unit; `note` goes after whatever the unit is.
 */
const PIECES: { test: RegExp; food: string; unit?: string; note?: string }[] = [
  { test: /^garlic cloves?$|^cloves? (?:of )?garlic$/, food: 'garlic', unit: 'cloves' },
  { test: /^(?:whole )?garlic (?:heads?|bulbs?)$|^(?:heads?|bulbs?) (?:of )?garlic$/, food: 'garlic', unit: 'heads' },
  {
    test: /^celery (?:stalks?|ribs?|sticks?)$|^(?:stalks?|ribs?|sticks?) (?:of )?celery$/,
    food: 'celery',
    unit: 'stalks',
  },
  {
    test: /^(scallion|green onion|spring onion|lemongrass)s? (?:stalks?|whites?|greens?|tops)$/,
    food: '$1',
    unit: 'stalks',
  },
  { test: new RegExp(`^(${HERBS}) sprigs?$|^sprigs? (?:of )?(${HERBS})$`), food: '$1$2', unit: 'sprigs' },
  { test: new RegExp(`^(${HERBS}) leaves$|^(${HERBS}) leaf$`), food: '$1$2', unit: 'leaves' },
  { test: new RegExp(`^(${HERBS}) (?:stems?|stalks?)$|^bunch (?:of )?(${HERBS})$`), food: '$1$2' },
  { test: /^(?:(?:piece|knob|thumb) (?:of )?)?ginger(?: root)?$/, food: 'ginger' },
  {
    test: /^(?:squeezed )?(lemon|lime|orange) juice$|^juice of (?:\d+ )?(lemon|lime|orange)s?$/,
    food: '$1$2s',
    note: 'juice',
  },
  {
    test: /^(lemon|lime|orange) (?:zest|peel|rind)$|^zest of (?:\d+ )?(lemon|lime|orange)s?$/,
    food: '$1$2s',
    note: 'zest',
  },
  { test: /^(lemon|lime|orange) wedges?$/, food: '$1s', unit: 'wedges' },
  { test: /^(lemon|lime|orange) slices?$/, food: '$1s', unit: 'slices' },
  { test: /^egg yolks?$/, food: 'eggs', unit: 'yolks' },
  { test: /^egg whites?$/, food: 'eggs', unit: 'whites' },
  { test: /^whole eggs?$/, food: 'eggs' },
];

/** Different words for the same thing in the shop, by merge key. */
const SAME: Record<string, string> = {
  'green onion': 'scallion',
  'spring onion': 'scallion',
  coriander: 'cilantro',
  courgette: 'zucchini',
  aubergine: 'eggplant',
  prawn: 'shrimp',
  rocket: 'arugula',
  capsicum: 'bell pepper',
  'garbanzo bean': 'chickpea',
  'yellow onion': 'onion',
  'brown onion': 'onion',
  'white sugar': 'sugar',
  'granulated sugar': 'sugar',
  'icing sugar': 'powdered sugar',
  "confectioners' sugar": 'powdered sugar',
  'confectioners sugar': 'powdered sugar',
  "confectioner's sugar": 'powdered sugar',
  'all purpose flour': 'flour',
  'plain flour': 'flour',
  'ap flour': 'flour',
  'unsalted butter': 'butter',
  'cold butter': 'butter',
  'cold unsalted butter': 'butter',
  'extra virgin olive oil': 'olive oil',
  'heavy whipping cream': 'heavy cream',
  'double cream': 'heavy cream',
  cornflour: 'cornstarch',
  'corn starch': 'cornstarch',
  'bicarbonate of soda': 'baking soda',
  'pure vanilla extract': 'vanilla extract',
  'chili flake': 'red pepper flake',
  'red chili flake': 'red pepper flake',
  'parmesan reggiano': 'parmesan',
  'parmigiano reggiano': 'parmesan',
  parmigiano: 'parmesan',
};

const MEATS = 'beef|pork|lamb|turkey|chicken|veal';

/** What to buy for an ingredient, and what its amount counts. */
function shopFor(name: string): { food: string; key: string; unit?: string; note?: string } {
  // "Minced" is dropped as prep, but minced beef is another thing than beef.
  const meat = name.match(new RegExp(`\\bminced (${MEATS})\\b|\\b(${MEATS}) mince\\b`, 'i'));
  let food = meat ? `ground ${(meat[1] ?? meat[2]).toLowerCase()}` : groceryName(name);
  let piece: (typeof PIECES)[number] | undefined;
  if ((piece = PIECES.find((p) => p.test.test(food)))) food = food.replace(piece.test, piece.food);
  const key = food
    .replace(/-/g, ' ')
    .replace(/yogh?ourt|yoghurt/g, 'yogurt')
    .replace(/\bchil(?:l?ies|lis?|es?|is)\b/g, 'chili')
    .replace(/ broth$/, ' stock')
    .replace(/^(parmesan|cheddar|mozzarella|feta|ricotta|halloumi|gruyere|monterey jack|mascarpone) cheese$/, '$1')
    .replace(/^ground (cinnamon|nutmeg|cumin|turmeric|allspice|cardamom)$/, '$1')
    .split(' ')
    .filter(Boolean)
    .map(singular)
    .join(' ');
  return { food, key: SAME[key] ?? key, unit: piece?.unit, note: piece?.note };
}

/**
 * An ingredient on the list. One in another language is sorted and merged by its English name but
 * listed in its own words; its juice or zest stays a line of its own.
 */
function listed(ing: Ingredient): ReturnType<typeof shopFor> & { label: string; own: boolean } {
  const latin = groceryName(ing.name);
  const own = !!ing.en || /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(ing.name);
  if (!own) {
    const shop = shopFor(ing.name);
    return { ...shop, label: latin && capital(shop.food), own };
  }
  const label = capital(
    ing.name
      .replace(/[(（].*?[)）]/g, ' ')
      .split(/[,;，、]| - /)[0]
      .replace(/\s+/g, ' ')
      .trim(),
  );
  if (!ing.en) return { food: label.toLowerCase(), key: label.toLowerCase(), label, own };
  const shop = shopFor(ing.en);
  const apart = !!shop.note;
  return { food: shop.food, key: apart ? groceryName(ing.en) : shop.key, label, own };
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Merge key: "Garlic cloves", "minced garlic" and "clove of garlic" are all garlic. */
export function groceryKey(name: string): string {
  return shopFor(name).key;
}

export function isStaple(name: string, staples: string[]): boolean {
  const n = groceryName(name);
  const { food } = shopFor(name);
  return STAPLES.some((s) => staples.includes(s.label) && (s.test.test(n) || s.test.test(food)));
}

const AISLE_RULES: [Aisle, RegExp][] = [
  [
    'Frozen & bakery',
    /\b(frozen|ice cream|breads?|tortillas?|buns?|pitas?|naan|baguettes?|croissants?|puff pastry|bagels?|brioche|wraps?|rolls|sourdough|ciabatta|focaccia|english muffins?)\b/,
  ],
  [
    'Pantry',
    /\b(stock|broth|bouillon|powder|paste|sauce|canned|tinned|dried|vinegar|oil|coconut milk|coconut cream|(almond|oat|soy) milk|peanut butter|nut butter|flour|noodles?|pasta|spaghetti|penne|orzo|couscous|quinoa|oats|lentils?|chickpeas|beans|breadcrumbs|panko|crumbs|sugar|syrup|honey|jam|mustard|ketchup|mayo|mayonnaise|gochujang|miso|tahini|sriracha|spices?|seasoning|cumin|paprika|cinnamon|oregano|cornstarch|starch|baking|yeast|cocoa|chocolate|vanilla|nuts|almonds|walnuts|cashews|pecans|seeds|raisins|rice|salt|pepper flakes|peppercorns|stock cubes?|matcha|tea|coffee|wine|capers|olives)\b/,
  ],
  [
    'Protein & dairy',
    /\b(chicken|beef|pork|bacon|ham|lamb|turkey|sausages?|chorizo|mince|steaks?|salmon|tuna|cod|shrimps?|prawns?|fish|fillets?|prosciutto|tofu|tempeh|eggs?|milk|butter|cheeses?|cream|yogh?urt|parmesan|mozzarella|feta|ricotta|halloumi|mascarpone|ghee|cottage|creme fraiche|buttermilk|paneer|burrata)\b/,
  ],
  [
    'Produce',
    /\b(onions?|garlic|shallots?|scallions?|spring onions?|green onions?|leeks?|tomato(es)?|potato(es)?|carrots?|celery|cucumbers?|zucchinis?|courgettes?|eggplants?|aubergines?|bell peppers?|peppers?|jalapenos?|chil(i|e|li)s?|lettuce|spinach|kale|arugula|rocket|cabbage|broccoli|cauliflower|mushrooms?|avocados?|lemons?|limes?|oranges?|apples?|bananas?|berries|strawberr(y|ies)|blueberr(y|ies)|raspberr(y|ies)|mangos?|mangoes|pineapples?|ginger|cilantro|coriander|parsley|basil|mint|dill|thyme|rosemary|sage|chives|herbs|corn|peas|asparagus|green beans|squash|pumpkin|beets?|radish(es)?|sprouts|salad|grapes|pears?|peaches|cherr(y|ies)|bok choy|fennel|lemongrass|edamame)\b/,
  ],
];

export function aisleFor(name: string): Aisle {
  const n = groceryName(name);
  for (const [aisle, re] of AISLE_RULES) if (re.test(n)) return aisle;
  return 'Other';
}

// ---------- Amounts ----------

type UnitInfo = { kind: 'mass' | 'volume'; factor: number; us: boolean; label: string };

const UNITS: Record<string, UnitInfo> = {};
const unit = (names: string[], info: UnitInfo) => names.forEach((n) => (UNITS[n] = info));
unit(['g', 'gr', 'gram', 'grams'], { kind: 'mass', factor: 1, us: false, label: 'g' });
unit(['kg', 'kilo', 'kilos', 'kilogram', 'kilograms'], { kind: 'mass', factor: 1000, us: false, label: 'kg' });
unit(['oz', 'ounce', 'ounces'], { kind: 'mass', factor: 28.35, us: true, label: 'oz' });
unit(['lb', 'lbs', 'pound', 'pounds'], { kind: 'mass', factor: 453.6, us: true, label: 'lb' });
unit(['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres'], {
  kind: 'volume',
  factor: 1,
  us: false,
  label: 'ml',
});
unit(['l', 'liter', 'liters', 'litre', 'litres'], { kind: 'volume', factor: 1000, us: false, label: 'l' });
unit(['tsp', 'teaspoon', 'teaspoons', 't'], { kind: 'volume', factor: 4.929, us: true, label: 'tsp' });
unit(['tbsp', 'tbs', 'tablespoon', 'tablespoons', 'T'], { kind: 'volume', factor: 14.787, us: true, label: 'tbsp' });
unit(['cup', 'cups', 'c'], { kind: 'volume', factor: 236.6, us: true, label: 'cup' });
unit(['fl oz', 'fluid ounce', 'fluid ounces'], { kind: 'volume', factor: 29.57, us: true, label: 'fl oz' });

function unitInfo(u: string): UnitInfo | null {
  const t = u.trim();
  return UNITS[t] ?? UNITS[t.toLowerCase().replace(/\.$/, '')] ?? null;
}

type Part = { amount: number; unit: string };

/** Things amounts are counted in, so one clove and two make "3 cloves". */
const COUNTED: Record<string, string> = {
  leaf: 'leaves',
  bunch: 'bunches',
  pinch: 'pinches',
  dash: 'dashes',
  ...Object.fromEntries(
    'clove head stalk sprig wedge slice yolk white can jar piece stick rib strip sheet handful bottle bag packet package'
      .split(' ')
      .map((w) => [w, `${w}s`]),
  ),
};

const decimal = (x: number) => (x >= 10 ? String(Math.round(x)) : String(Math.round(x * 10) / 10));

/** Adds up amounts of one item. Same units add directly; mixed units convert to one. */
export function sumAmounts(parts: Part[]): string {
  const out: string[] = [];
  const byKind: Record<'mass' | 'volume', Part[]> = { mass: [], volume: [] };
  const counts = new Map<string, { amount: number; unit: string }>();
  for (const p of parts) {
    const info = unitInfo(p.unit);
    if (info) byKind[info.kind].push(p);
    else {
      const key = singular(p.unit.trim().toLowerCase());
      const c = counts.get(key);
      if (c) c.amount += p.amount;
      else counts.set(key, { amount: p.amount, unit: p.unit.trim() });
    }
  }
  for (const kind of ['mass', 'volume'] as const) {
    const ps = byKind[kind];
    if (!ps.length) continue;
    const labels = new Set(ps.map((p) => unitInfo(p.unit)!.label));
    if (labels.size === 1) {
      const label = [...labels][0];
      const total = ps.reduce((s, p) => s + p.amount, 0);
      out.push(`${unitInfo(label)!.us ? formatQuantity(total) : decimal(total)} ${label}`);
      continue;
    }
    const base = ps.reduce((s, p) => s + p.amount * unitInfo(p.unit)!.factor, 0);
    const allUs = ps.every((p) => unitInfo(p.unit)!.us);
    if (kind === 'mass') {
      if (allUs) out.push(base >= 453.6 ? `${formatQuantity(base / 453.6)} lb` : `${formatQuantity(base / 28.35)} oz`);
      else out.push(base >= 1000 ? `${decimal(base / 1000)} kg` : `${decimal(base)} g`);
    } else if (allUs) {
      const tsp = base / 4.929;
      if (tsp >= 12) out.push(`${formatQuantity(tsp / 48)} cup`);
      else if (tsp >= 3) out.push(`${formatQuantity(tsp / 3)} tbsp`);
      else out.push(`${formatQuantity(tsp)} tsp`);
    } else out.push(base >= 1000 ? `${decimal(base / 1000)} l` : `${decimal(base)} ml`);
  }
  for (const [key, c] of counts) {
    const label = COUNTED[key] ? (c.amount > 1 ? COUNTED[key] : key) : c.unit;
    out.push(label ? `${formatQuantity(c.amount)} ${label}` : formatQuantity(c.amount));
  }
  return out.join(' + ');
}

// ---------- The list ----------

export type GrocerySource = {
  id: string;
  title: string;
  ingredients: Ingredient[];
  baseServings: number;
  servings: number;
  addedAt: string;
};

export type GroceryItem = {
  key: string;
  name: string;
  aisle: Aisle;
  qty: string;
  /** Recipe titles the item comes from. */
  from: string[];
  /** When the newest recipe needing it was added; a tick older than this no longer counts. */
  latestAt: string;
};

/** Comes out of the tap or the freezer, never off a shelf. */
const NOT_SHOPPED = /^((hot|cold|warm|boiling|ice|tap|filtered) )?water$|^ice( cubes?)?$/;

export function buildGroceryList(sources: GrocerySource[], staples: string[]): GroceryItem[] {
  // Amounts of juice or zest are kept apart from the fruit's own: "1 + 2 tbsp juice".
  const items = new Map<string, GroceryItem & { parts: Map<string, Part[]> }>();
  for (const src of sources) {
    const scale = src.baseServings > 0 ? src.servings / src.baseServings : 1;
    for (const ing of src.ingredients) {
      const { food, key, unit: counts, note = '', label, own } = listed(ing);
      const english = knownName(ing);
      if (!label || NOT_SHOPPED.test(groceryName(english)) || isStaple(english, staples)) continue;
      let item = items.get(key);
      if (!item) {
        item = { key, name: label, aisle: aisleFor(food), qty: '', from: [], latestAt: src.addedAt, parts: new Map() };
        items.set(key, item);
      }
      // Of two names for one thing the fuller one says more: "Unsalted butter" over "Butter".
      else if (!own && groceryName(food).split(' ').length > item.name.split(' ').length) item.name = label;
      if (!item.from.includes(src.title)) item.from.push(src.title);
      if (src.addedAt > item.latestAt) item.latestAt = src.addedAt;
      if (ing.quantity !== null) {
        // "3 lemon" as the unit of lemon juice is three lemons.
        const fruit = note && (!ing.unit || key === singular(ing.unit.trim().toLowerCase()));
        const group = fruit ? '' : note;
        const part = { amount: ing.quantity * scale, unit: fruit ? '' : ing.unit.trim() || counts || '' };
        item.parts.set(group, [...(item.parts.get(group) ?? []), part]);
      }
    }
  }
  return [...items.values()]
    .map(({ parts, ...item }) => ({
      ...item,
      qty: [...parts]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([note, ps]) => [sumAmounts(ps), note].filter(Boolean).join(' '))
        .join(' + '),
    }))
    .sort((a, b) => AISLES.indexOf(a.aisle) - AISLES.indexOf(b.aisle) || a.name.localeCompare(b.name));
}
