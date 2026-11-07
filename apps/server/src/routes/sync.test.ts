import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { createApp } from '../app';
import { openDb } from '../db';

type Pull = {
  version: number;
  more: boolean;
  changes: { kind: string; id: string; data: Record<string, unknown> | null; deleted: boolean }[];
};

function setup() {
  const db = openDb(':memory:');
  const dataDir = mkdtempSync(path.join(tmpdir(), 'dinnershelf-sync-'));
  const app = createApp({ db, dataDir, sendEmail: async () => {} });
  for (const [user, token] of [
    ['u1', 'tok1'],
    ['u2', 'tok2'],
  ]) {
    db.prepare(`INSERT INTO users (id, email, created_at) VALUES (?, ?, 'x')`).run(user, `${user}@x.co`);
    db.prepare(`INSERT INTO sessions VALUES (?, ?, 'x', 'x')`).run(
      createHash('sha256').update(token).digest('hex'),
      user,
    );
  }
  const syncAs = async (token: string, since: number, changes: unknown[]) =>
    (await (
      await app.request('/sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ since, changes }),
      })
    ).json()) as Pull;
  return { app, syncAs };
}

const rec = (id: string, title: string, updatedAt: string, deleted = false) => ({
  kind: 'recipes',
  id,
  data: deleted ? null : { id, title },
  deleted,
  updatedAt,
});

describe('sync', () => {
  it('passes changes between devices of the same account only', async () => {
    const { syncAs } = setup();
    const a = await syncAs('tok1', 0, [rec('r1', 'Soup', '2026-11-04T10:00:00.000Z')]);
    expect(a.changes).toHaveLength(1);

    // Second device pulls everything, then gets only what is new.
    const b = await syncAs('tok1', 0, []);
    expect(b.changes.map((c) => c.data?.title)).toEqual(['Soup']);
    expect((await syncAs('tok1', b.version, [])).changes).toEqual([]);

    expect((await syncAs('tok2', 0, [])).changes).toEqual([]);
  });

  it('keeps the later edit and passes deletions', async () => {
    const { syncAs } = setup();
    await syncAs('tok1', 0, [rec('r1', 'New title', '2026-11-04T12:00:00.000Z')]);
    const stale = await syncAs('tok1', 0, [rec('r1', 'Old title', '2026-11-04T11:00:00.000Z')]);
    expect(stale.changes[0].data?.title).toBe('New title');

    const del = await syncAs('tok1', stale.version, [rec('r1', '', '2026-11-04T13:00:00.000Z', true)]);
    expect(del.changes[0]).toMatchObject({ id: 'r1', deleted: true, data: null });
  });

  it('stores photos per account and rejects anything but JPEG', async () => {
    const { app } = setup();
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) as Uint8Array<ArrayBuffer>;
    const put = (token: string, name: string, body: Uint8Array<ArrayBuffer>) =>
      app.request(`/sync/files/${name}`, { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body });
    expect((await put('tok1', 'r1.jpg', jpeg)).status).toBe(200);
    expect((await put('tok1', 'r1.jpg', new Uint8Array([1, 2, 3, 4]))).status).toBe(400);
    expect((await put('tok1', '..%2Fx.jpg', jpeg)).status).toBe(400);
    const got = await app.request('/sync/files/r1.jpg', { headers: { Authorization: 'Bearer tok1' } });
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(jpeg);
    expect((await app.request('/sync/files/r1.jpg', { headers: { Authorization: 'Bearer tok2' } })).status).toBe(404);
    expect((await app.request('/sync/files/r1.jpg')).status).toBe(401);
  });
});
