import type { SQLiteDatabase } from 'expo-sqlite';

import type { RecipeDraft } from '@ladle/shared';

import { createCollection, insertRecipe } from './repo';

/** Development-only sample library, matching the recipes on the design canvas. */

const step = (text: string, timerSeconds: number | null = null, timerLabel: string | null = null) => ({
  text,
  timerSeconds,
  timerLabel,
});
const ing = (name: string, quantity: number | null, unit = '') => ({ name, quantity, unit });
const nut = (kcal: number, protein: number, carbs: number, fat: number) => ({
  kcal,
  protein,
  carbs,
  fat,
  fiber: null,
  sodium: null,
});

const SALMON: RecipeDraft = {
  title: 'Crispy Gochujang Salmon Bowl',
  source: { platform: 'tiktok', url: 'https://www.tiktok.com/@cookwithmaya/video/7341', author: '@cookwithmaya' },
  totalMinutes: 25,
  servings: 2,
  ingredients: [
    ing('Salmon fillets, skin off', 2, '× 150 g'),
    ing('Jasmine rice', 1, 'cup'),
    ing('Gochujang', 2, 'tbsp'),
    ing('Honey', 1, 'tbsp'),
    ing('Soy sauce', 1, 'tbsp'),
    ing('Toasted sesame oil', 1, 'tsp'),
    ing('Cornstarch', 1, 'tbsp'),
    ing('Avocado', 1),
    ing('Scallions', 2),
  ],
  steps: [
    step('Rinse the rice and cook according to the package.', 900, 'Rice'),
    step('Cube the salmon and toss with cornstarch and a pinch of salt.'),
    step('Air-fry at 200°C for 10–12 min until golden and crispy.', 720, 'Air fryer · 200°C'),
    step('Whisk gochujang, honey, soy sauce and sesame oil.'),
    step('Toss the crispy salmon in the sauce while hot.'),
    step('Serve over rice with sliced avocado and scallions.'),
  ],
  nutrition: { kcal: 540, protein: 38, carbs: 52, fat: 19, fiber: 6, sodium: 820 },
};

type Short = [
  title: string,
  platform: RecipeDraft['source']['platform'],
  minutes: number,
  kcal: number,
  cols: string[],
];

const OTHERS: Short[] = [
  ['Creamy Tuscan Chickpeas', 'instagram', 20, 460, ['Weeknight']],
  ['Lemon Garlic Orzo', 'youtube', 18, 520, ['Weeknight']],
  ['Cottage Cheese Flatbread', 'instagram', 15, 290, ['High protein']],
  ['Sheet-Pan Chicken Shawarma', 'website', 35, 480, ['Meal prep']],
  ['Greek Yogurt & Berry Bowl', 'screenshot', 5, 340, ['Brunch', 'High protein']],
  ['Miso Butter Mushroom Pasta', 'instagram', 22, 590, ['Weeknight']],
  ['Overnight Matcha Oats', 'pinterest', 5, 380, ['Brunch']],
  ['Air Fryer Birria Tacos', 'tiktok', 40, 610, []],
];

function shortDraft([title, platform, minutes, kcal]: Short): RecipeDraft {
  return {
    title,
    source: { platform, url: null, author: null },
    totalMinutes: minutes,
    servings: 2,
    ingredients: [ing('Main ingredient', 2, 'cups'), ing('Olive oil', 1, 'tbsp'), ing('Salt', null, 'to taste')],
    steps: [step('Prep the ingredients.'), step('Cook until done.'), step('Serve.')],
    nutrition: nut(kcal, Math.round(kcal / 20), Math.round(kcal / 10), Math.round(kcal / 30)),
  };
}

export async function seedDemoLibrary(db: SQLiteDatabase) {
  const names = ['Weeknight', 'High protein', 'Meal prep', 'Brunch', 'Desserts'];
  const ids: Record<string, string> = {};
  for (const [i, name] of names.entries()) ids[name] = await createCollection(db, name, { pinned: i < 2 });

  // Oldest first so the newest ends up on top of "Recently saved".
  const base = Date.now() - OTHERS.length * 86_400_000;
  for (const [i, r] of [...OTHERS].reverse().entries()) {
    await insertRecipe(db, shortDraft(r), {
      collectionIds: r[4].map((n) => ids[n]),
      createdAt: new Date(base + i * 86_400_000).toISOString(),
    });
  }
  await insertRecipe(db, SALMON, {
    collectionIds: [ids['Weeknight'], ids['High protein']],
    cookedCount: 2,
  });
}
