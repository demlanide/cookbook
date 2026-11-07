import type { ImportResponse } from '@dinnershelf/shared';
import { describe, expect, it } from 'vitest';

import { recordImport, REPORTS_PER_DAY } from '../discover';

import { adminKit } from './recipes-testkit';

/** A recipe people imported and saved: live in Discover. */
function liveRecipe(k: ReturnType<typeof adminKit>, n = 1) {
  const url = `https://www.tiktok.com/@cookwithmaya/video/90${n}`;
  const id = recordImport(k.db, {
    ok: true,
    via: 'caption',
    draft: {
      title: `Salmon Bowl ${n}`,
      source: { platform: 'tiktok', url, author: '@cookwithmaya' },
      totalMinutes: 20,
      servings: 2,
      ingredients: [{ name: 'Salmon', quantity: 2, unit: '', estimated: false }],
      steps: [{ text: 'Cook it.', timerSeconds: null, timerLabel: null }],
      nutrition: null,
    },
    thumbnailUrl: null,
  } as unknown as ImportResponse)!;
  k.db.prepare(`UPDATE discover_recipes SET status = 'live' WHERE id = ?`).run(id);
  const { rcp_id } = k.db.prepare('SELECT rcp_id FROM discover_recipes WHERE id = ?').get(id) as { rcp_id: string };
  return { id, rcp: rcp_id };
}

const report = (k: ReturnType<typeof adminKit>, id: string, device: string, body: unknown) =>
  k.app.request(`/discover/recipes/${id}/report`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-ds-device': device },
    body: JSON.stringify(body),
  });

const device = (n: number) => `device-report-test-${String(n).padStart(6, '0')}`;
const status = (k: ReturnType<typeof adminKit>, id: string) =>
  (k.db.prepare('SELECT status FROM discover_recipes WHERE id = ?').get(id) as { status: string }).status;
const openReports = (k: ReturnType<typeof adminKit>, id: string) =>
  (
    k.db.prepare('SELECT count(*) AS n FROM discover_reports WHERE recipe_id = ? AND resolved_at IS NULL').get(id) as {
      n: number;
    }
  ).n;

describe('reports from Discover', () => {
  it('needs a known reason and a short note', async () => {
    const k = adminKit();
    const r = liveRecipe(k);
    expect((await report(k, r.id, device(1), {})).status).toBe(400);
    expect((await report(k, r.id, device(1), { reason: 'boring' })).status).toBe(400);
    expect((await report(k, r.id, device(1), { reason: 'spam', note: 'x'.repeat(501) })).status).toBe(400);
    expect((await report(k, 'no-such-recipe', device(1), { reason: 'spam' })).status).toBe(404);
    expect((await report(k, r.id, device(1), { reason: 'offensive', note: 'Rude caption' })).status).toBe(200);
    expect(k.db.prepare('SELECT reason, note FROM discover_reports').get()).toEqual({
      reason: 'offensive',
      note: 'Rude caption',
    });
  });

  it('keeps one open report per person and recipe', async () => {
    const k = adminKit();
    const r = liveRecipe(k);
    for (let i = 0; i < 3; i++) expect((await report(k, r.id, device(1), { reason: 'spam' })).status).toBe(200);
    expect(openReports(k, r.id)).toBe(1);
    expect(status(k, r.id)).toBe('live');
  });

  it(`allows ${REPORTS_PER_DAY} reports a day from one person`, async () => {
    const k = adminKit();
    const ids = Array.from({ length: REPORTS_PER_DAY + 1 }, (_, i) => liveRecipe(k, i + 1).id);
    for (const id of ids.slice(0, REPORTS_PER_DAY)) {
      expect((await report(k, id, device(1), { reason: 'spam' })).status).toBe(200);
    }
    expect((await report(k, ids[REPORTS_PER_DAY], device(1), { reason: 'spam' })).status).toBe(429);
    // Someone else still can.
    expect((await report(k, ids[REPORTS_PER_DAY], device(2), { reason: 'spam' })).status).toBe(200);
  });

  it('takes a recipe out of Discover after three people report it, and dismissing puts it back', async () => {
    const k = adminKit();
    const r = liveRecipe(k);
    await report(k, r.id, device(1), { reason: 'offensive' });
    await report(k, r.id, device(2), { reason: 'spam' });
    expect(status(k, r.id)).toBe('live');
    await report(k, r.id, device(3), { reason: 'offensive', note: 'Not food' });
    expect(status(k, r.id)).toBe('needs_review');
    expect((await k.app.request(`/discover/recipes/${r.id}`)).status).toBe(404);

    const owner = await k.as('owner');
    // The Reported tab lists it, with a count; the card shows the reports.
    const list = await (await owner.get('/admin/recipes?status=reported')).text();
    expect(list).toContain('Reported · 1');
    expect(list).toContain('3 open reports');
    expect(list).toContain('Not food');
    const api = (await (await owner.get(`/admin/v1/recipes/${r.rcp}`)).json()) as { recipe: { reports: unknown[] } };
    expect(api.recipe.reports).toHaveLength(3);

    const res = await owner.post(`/admin/recipes/${r.rcp}/dismiss-reports`);
    expect(res.headers.get('location')).toContain('ok=');
    expect(status(k, r.id)).toBe('live');
    expect(openReports(k, r.id)).toBe(0);
    expect((await k.app.request(`/discover/recipes/${r.id}`)).status).toBe(200);
    const actions = k.db
      .prepare(`SELECT action FROM audit_log WHERE object_id = ? ORDER BY id`)
      .all(r.rcp)
      .map((x) => (x as { action: string }).action);
    expect(actions).toEqual(['recipe.reported_out', 'recipe.reports_dismissed']);
    // Nothing left to dismiss.
    expect((await owner.post(`/admin/recipes/${r.rcp}/dismiss-reports`)).headers.get('location')).toContain('err=');
  });

  it('hiding a reported recipe closes its reports', async () => {
    const k = adminKit();
    const r = liveRecipe(k);
    await report(k, r.id, device(1), { reason: 'copyright' });
    const editor = await k.as('editor');
    await editor.post(`/admin/recipes/${r.rcp}/hide`);
    expect(status(k, r.id)).toBe('hidden');
    expect(openReports(k, r.id)).toBe(0);
    expect(k.db.prepare('SELECT resolution FROM discover_reports').get()).toEqual({ resolution: 'hidden' });
  });

  it('lets only roles that edit recipes handle reports', async () => {
    const k = adminKit();
    const r = liveRecipe(k);
    await report(k, r.id, device(1), { reason: 'spam' });
    const support = await k.as('support');
    expect((await support.get(`/admin/recipes?id=${r.rcp}`)).status).toBe(200);
    expect((await support.post(`/admin/recipes/${r.rcp}/dismiss-reports`)).status).toBe(403);
    expect((await support.json('POST', `/admin/v1/recipes/${r.rcp}/dismiss-reports`)).status).toBe(403);
    const analyst = await k.as('analyst');
    expect((await analyst.post(`/admin/recipes/${r.rcp}/dismiss-reports`)).status).toBe(403);
    expect(openReports(k, r.id)).toBe(1);
    const editor = await k.as('editor');
    expect((await editor.json('POST', `/admin/v1/recipes/${r.rcp}/dismiss-reports`)).status).toBe(200);
    expect(openReports(k, r.id)).toBe(0);
  });
});
