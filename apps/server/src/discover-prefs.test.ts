import { describe, expect, it } from 'vitest';

import { openDb } from './db';
import { createEdit, discoverHome, getEdit, listDiscover, prefsFrom } from './discover';

function setup() {
  const db = openDb(':memory:');
  const add = (id: string, title: string, ingredients: string[]) =>
    db
      .prepare(
        `INSERT INTO discover_recipes (id, source_url, platform, author, title, servings, total_minutes, ingredients, steps,
           status, save_count, created_at, updated_at)
         VALUES (?, ?, 'tiktok', '@cook', ?, 2, 20, ?, '[]', 'live', 0, ?, ?)`,
      )
      .run(
        id,
        `https://www.tiktok.com/@cook/video/${id}`,
        title,
        JSON.stringify(ingredients.map((name) => ({ name, quantity: 1, unit: '', estimated: false }))),
        new Date().toISOString(),
        new Date().toISOString(),
      );
  add('r1', 'Lentil Soup', ['Red lentils', 'Carrots']);
  add('r2', 'Butter Chicken', ['Chicken thighs', 'Butter', 'Cream']);
  add('r3', 'Peanut Noodles', ['Rice noodles', 'Peanut butter']);
  return db;
}

describe('Discover and the cook’s diet', () => {
  it('reads diet and allergies from the query, ignoring unknown names', () => {
    expect(prefsFrom({ diets: 'vegan,keto', allergies: 'peanuts' })).toEqual({ diets: ['vegan'], allergies: ['peanuts'] });
    expect(prefsFrom({})).toBeNull();
  });

  it('leaves clashing recipes out of the feed and lists', () => {
    const db = setup();
    const prefs = { diets: ['vegan' as const], allergies: ['peanuts' as const] };
    expect(discoverHome(db, null, Date.now(), prefs).trending.map((c) => c.title)).toEqual(['Lentil Soup']);
    expect(listDiscover(db, { prefs }).items.map((c) => c.title)).toEqual(['Lentil Soup']);
    expect(listDiscover(db, {}).total).toBe(3);
  });

  it('lists only recipes that suit a meal', () => {
    const db = setup();
    db.prepare(`UPDATE discover_recipes SET title = 'Cranberry Sauce' WHERE id = 'r3'`).run();
    expect(listDiscover(db, { meal: 'dinner' }).items.map((c) => c.title).sort()).toEqual(['Butter Chicken', 'Lentil Soup']);
    expect(listDiscover(db, { meal: 'breakfast' }).total).toBe(0);
  });

  it('keeps an Edit whole and marks what clashes', () => {
    const db = setup();
    const id = createEdit(db, { title: 'Weeknights', blurb: '', recipeIds: ['r1', 'r2', 'r3'] });
    db.prepare(`UPDATE edits SET status = 'live' WHERE id = ?`).run(id);
    const edit = getEdit(db, id, { diets: ['vegetarian'], allergies: ['peanuts'] })!;
    expect(edit.recipes.map((r) => [r.title, r.conflicts ?? []])).toEqual([
      ['Lentil Soup', []],
      ['Butter Chicken', ['Not vegetarian']],
      ['Peanut Noodles', ['Contains peanuts']],
    ]);
  });
});
