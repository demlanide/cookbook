import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { Context } from 'hono';

import type { Db } from './db';
import { assertPublic } from './import/website';

/**
 * Discover covers are kept on our server: the post thumbnails TikTok and Instagram hand out are
 * signed links that stop working within days, which would leave Discover, and anyone importing a
 * kept recipe, without a picture.
 */

const MAX_BYTES = 5_000_000;
const IMAGE = /^image\/(jpeg|png|webp|gif|heic|avif)$/;

export const coverPath = (dataDir: string, id: string) => path.join(dataDir, 'covers', `${id}.img`);
export const coverRoute = (id: string) => `/discover/recipes/${id}/cover`;

export type FetchCover = (url: URL) => Promise<{ mime: string; data: Buffer } | null>;

/** Downloads a public image, refusing private addresses at every redirect. */
export const fetchCover: FetchCover = async (url) => {
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    await assertPublic(current);
    const res = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
    const next = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && next) {
      current = new URL(next, current);
      continue;
    }
    const mime = res.headers.get('content-type')?.split(';')[0].trim() ?? '';
    if (!res.ok || !IMAGE.test(mime)) return null;
    const data = Buffer.from(await res.arrayBuffer());
    return data.length > 0 && data.length <= MAX_BYTES ? { mime, data } : null;
  }
  return null;
};

/** Keeps a copy of a recipe's cover, once. Failures leave the original link in place. */
export async function keepCover(db: Db, dataDir: string, id: string, imageUrl: string | null, fetch = fetchCover) {
  if (!imageUrl) return;
  const row = db.prepare('SELECT cover_mime FROM discover_recipes WHERE id = ?').get(id) as
    { cover_mime: string | null } | undefined;
  if (!row || row.cover_mime) return;
  try {
    const img = await fetch(new URL(imageUrl));
    if (!img) return;
    await mkdir(path.dirname(coverPath(dataDir, id)), { recursive: true });
    await writeFile(coverPath(dataDir, id), img.data);
    db.prepare('UPDATE discover_recipes SET cover_mime = ? WHERE id = ?').run(img.mime, id);
  } catch (err) {
    console.warn('cover not kept', id, (err as Error).message);
  }
}

export async function readCover(db: Db, dataDir: string, id: string) {
  const row = db.prepare('SELECT cover_mime FROM discover_recipes WHERE id = ?').get(id) as
    { cover_mime: string | null } | undefined;
  if (!row?.cover_mime) return null;
  const data = await readFile(coverPath(dataDir, id)).catch(() => null);
  return data ? { mime: row.cover_mime, data } : null;
}

/** Where the phone reaches this server: the configured public address, else the one it used. */
export function origin(c: Context): string {
  return process.env.LADLE_PUBLIC_URL?.replace(/\/+$/, '') ?? new URL(c.req.url).origin;
}

/** Turns the server-relative image links in a Discover answer into full ones. */
export function withOrigin<T>(value: T, base: string): T {
  if (Array.isArray(value)) return value.map((v) => withOrigin(v, base)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        k === 'imageUrl' && typeof v === 'string' && v.startsWith('/') ? `${base}${v}` : withOrigin(v, base),
      ]),
    ) as T;
  }
  return value;
}
