import { formatQuantity } from './scale';
import type { Ingredient } from './recipe';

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

/** Merge key: "Garlic cloves" and "garlic clove" are the same item. */
export function groceryKey(name: string): string {
  return groceryName(name).split(' ').map(singular).join(' ');
}

export function isStaple(name: string, staples: string[]): boolean {
  const n = groceryName(name);
  return STAPLES.some((s) => staples.includes(s.label) && s.test.test(n));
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
  for (const c of counts.values())
    out.push(c.unit ? `${formatQuantity(c.amount)} ${c.unit}` : formatQuantity(c.amount));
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
  const items = new Map<string, GroceryItem & { parts: Part[] }>();
  for (const src of sources) {
    const scale = src.baseServings > 0 ? src.servings / src.baseServings : 1;
    for (const ing of src.ingredients) {
      const name = groceryName(ing.name);
      if (!name || NOT_SHOPPED.test(name) || isStaple(ing.name, staples)) continue;
      const key = groceryKey(ing.name);
      let item = items.get(key);
      if (!item) {
        item = {
          key,
          name: name.charAt(0).toUpperCase() + name.slice(1),
          aisle: aisleFor(ing.name),
          qty: '',
          from: [],
          latestAt: src.addedAt,
          parts: [],
        };
        items.set(key, item);
      }
      if (!item.from.includes(src.title)) item.from.push(src.title);
      if (src.addedAt > item.latestAt) item.latestAt = src.addedAt;
      if (ing.quantity !== null) item.parts.push({ amount: ing.quantity * scale, unit: ing.unit });
    }
  }
  return [...items.values()]
    .map(({ parts, ...item }) => ({ ...item, qty: sumAmounts(parts) }))
    .sort((a, b) => AISLES.indexOf(a.aisle) - AISLES.indexOf(b.aisle) || a.name.localeCompare(b.name));
}
