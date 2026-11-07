import { describe, expect, it } from 'vitest';

import type { RecipeDraft } from '@dinnershelf/shared';

import { buildDraft, type EditorFields } from './editor-draft';

const base: RecipeDraft = {
  title: 'Old',
  source: { platform: 'tiktok', url: 'https://www.tiktok.com/@maya/video/1', author: '@maya' },
  totalMinutes: 25,
  servings: 2,
  ingredients: [],
  steps: [],
  nutrition: { kcal: 540, protein: 38, carbs: 52, fat: 19, fiber: null, sodium: null },
};

const fields = (over: Partial<EditorFields> = {}): EditorFields => ({
  title: ' Salmon Bowl ',
  minutes: '30',
  servings: 3,
  ingredients: [
    { amount: '1½ cup', name: 'Rice' },
    { amount: 'to taste', name: 'Salt' },
    { amount: '2', name: '   ' },
  ],
  steps: [
    { text: 'Air-fry 12 min.', original: { text: 'Air-fry 12 min.', timerSeconds: 720, timerLabel: 'Air fryer' } },
    { text: 'Bake for 20 minutes.', original: null },
    { text: '  ', original: null },
  ],
  sourceUrl: 'https://www.tiktok.com/@maya/video/1',
  ...over,
});

describe('buildDraft', () => {
  it('parses amounts, drops blank rows and keeps source and nutrition', () => {
    const r = buildDraft(fields(), base);
    if (!r.ok) throw new Error(r.error);
    expect(r.draft.title).toBe('Salmon Bowl');
    expect(r.draft.totalMinutes).toBe(30);
    expect(r.draft.ingredients).toEqual([
      { name: 'Rice', quantity: 1.5, unit: 'cup' },
      { name: 'Salt', quantity: null, unit: 'to taste' },
    ]);
    expect(r.draft.source).toEqual(base.source);
    expect(r.draft.nutrition).toBe(base.nutrition);
  });

  it('keeps an imported timer for unchanged steps and finds one in new text', () => {
    const r = buildDraft(fields(), base);
    if (!r.ok) throw new Error(r.error);
    expect(r.draft.steps).toEqual([
      { text: 'Air-fry 12 min.', timerSeconds: 720, timerLabel: 'Air fryer' },
      { text: 'Bake for 20 minutes.', timerSeconds: 1200, timerLabel: null },
    ]);
  });

  it('re-reads the timer when an imported step was edited', () => {
    const r = buildDraft(
      fields({
        steps: [
          {
            text: 'Air-fry 15 min.',
            original: { text: 'Air-fry 12 min.', timerSeconds: 720, timerLabel: 'Air fryer' },
          },
        ],
      }),
      base,
    );
    expect(r.ok && r.draft.steps[0]).toEqual({ text: 'Air-fry 15 min.', timerSeconds: 900, timerLabel: null });
  });

  it('adds https to a bare link and clears an emptied one', () => {
    const a = buildDraft(fields({ sourceUrl: 'grandmas-recipes.com/cake' }), base);
    expect(a.ok && a.draft.source.url).toBe('https://grandmas-recipes.com/cake');
    const b = buildDraft(fields({ sourceUrl: '' }), base);
    expect(b.ok && b.draft.source.url).toBeNull();
  });

  it('asks for a name and for some content', () => {
    expect(buildDraft(fields({ title: ' ' }), base)).toEqual({ ok: false, error: 'Give the recipe a name.' });
    expect(buildDraft(fields({ ingredients: [], steps: [] }), base)).toEqual({
      ok: false,
      error: 'Add at least one ingredient or step.',
    });
  });
});
