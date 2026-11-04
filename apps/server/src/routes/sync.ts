import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';

import type { Db } from '../db';
import { FILE_NAME, sync, SyncBody, userFileDir } from '../sync';
import { requireUser, type Env } from './account';

/** Backup and sync of a signed-in cook's library across their devices. */
export function syncRoutes({ db, dataDir }: { db: Db; dataDir: string }) {
  const r = new Hono<Env>();
  r.use('/sync', requireUser(db));
  r.use('/sync/*', requireUser(db));

  r.post('/sync', bodyLimit({ maxSize: 10 * 1024 * 1024 }), async (c) => {
    const body = SyncBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ ok: false, message: 'Send { since, changes }' }, 400);
    return c.json({ ok: true, ...sync(db, c.get('user').id, body.data.since, body.data.changes) });
  });

  r.put('/sync/files/:name', bodyLimit({ maxSize: 6 * 1024 * 1024 }), async (c) => {
    const name = c.req.param('name');
    if (!FILE_NAME.test(name)) return c.json({ ok: false, message: 'Bad file name' }, 400);
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    // JPEG only: starts with FF D8.
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8)
      return c.json({ ok: false, message: 'Not a JPEG' }, 400);
    await writeFile(path.join(userFileDir(dataDir, c.get('user').id), name), bytes);
    return c.json({ ok: true });
  });

  r.get('/sync/files/:name', async (c) => {
    const name = c.req.param('name');
    if (!FILE_NAME.test(name)) return c.json({ ok: false }, 400);
    const file = path.join(userFileDir(dataDir, c.get('user').id), name);
    if (!existsSync(file)) return c.json({ ok: false }, 404);
    return c.body(new Uint8Array(await readFile(file)), 200, { 'Content-Type': 'image/jpeg' });
  });

  return r;
}
