import type { Db } from './db';
import { fetchPage } from './import/website';

/**
 * Creator profile pictures for Discover, read from their public profile page and kept here:
 * the social networks' image links are signed and stop working within days.
 */

export const AVATAR_PLATFORMS = ['tiktok', 'instagram', 'youtube'] as const;
export type AvatarPlatform = (typeof AVATAR_PLATFORMS)[number];

const FRESH_MS = 14 * 24 * 3600_000;
/** After a miss (private profile, page changed), try again a day later. */
const RETRY_MS = 24 * 3600_000;
const MAX_BYTES = 2_000_000;

/** Image hosts the profile pages point to. Anything else is not fetched. */
const IMAGE_HOSTS = [
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokcdn-eu.com',
  'ibyteimg.com',
  'cdninstagram.com',
  'fbcdn.net',
  'googleusercontent.com',
  'ggpht.com',
];

export type Avatar = { mime: string; data: Buffer };

export type AvatarDeps = {
  fetchText: (url: URL) => Promise<string>;
  fetchImage: (url: URL) => Promise<Avatar | null>;
};

export function profileUrl(platform: AvatarPlatform, name: string): URL {
  if (platform === 'tiktok') return new URL(`https://www.tiktok.com/@${name}`);
  if (platform === 'youtube') return new URL(`https://www.youtube.com/@${name}`);
  return new URL(`https://www.instagram.com/${name}/`);
}

const unescapeJson = (s: string) =>
  s
    .replace(/\\u002F/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&');

/** The profile picture's address on a profile page, or null. */
export function avatarInPage(platform: AvatarPlatform, html: string): URL | null {
  const raw =
    platform === 'tiktok'
      ? (html.match(/"avatarLarger":"([^"]+)"/)?.[1] ?? html.match(/"avatarMedium":"([^"]+)"/)?.[1])
      : (html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/)?.[1] ??
        html.match(/<meta[^>]+content="([^"]+)"[^>]+property="og:image"/)?.[1]);
  if (!raw) return null;
  try {
    const url = new URL(unescapeJson(raw));
    return url.protocol === 'https:' && allowedImageHost(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

export function allowedImageHost(host: string): boolean {
  return IMAGE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

/** "@Name.Here" → "name.here"; null for anything that isn't a plain handle. */
export function cleanHandle(handle: string): string | null {
  const name = handle.replace(/^@/, '').toLowerCase();
  return /^[\w.-]{1,60}$/.test(name) ? name : null;
}

type Row = { mime: string | null; data: Buffer | null; fetched_at: number };
const inFlight = new Map<string, Promise<Avatar | null>>();

/** The creator's picture, from the cache or their profile. Null when there is none to show. */
export async function getAvatar(
  db: Db,
  platform: AvatarPlatform,
  handle: string,
  deps: AvatarDeps = liveAvatarDeps,
  now = Date.now(),
): Promise<Avatar | null> {
  const name = cleanHandle(handle);
  if (!name) return null;
  const key = `${platform}:${name}`;
  const row = db.prepare('SELECT mime, data, fetched_at FROM creator_avatars WHERE key = ?').get(key) as
    Row | undefined;
  const cached = row?.data && row.mime ? { mime: row.mime, data: row.data } : null;
  if (row && now - row.fetched_at < (cached ? FRESH_MS : RETRY_MS)) return cached;

  let pending = inFlight.get(key);
  if (!pending) {
    pending = (async () => {
      const found = await lookUp(platform, name, deps).catch(() => null);
      // Keep an older picture when the profile can't be read right now.
      const keep = found ?? cached;
      db.prepare(
        `INSERT INTO creator_avatars (key, mime, data, fetched_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET mime = excluded.mime, data = excluded.data, fetched_at = excluded.fetched_at`,
      ).run(key, keep?.mime ?? null, keep?.data ?? null, found || !cached ? now : now - FRESH_MS + RETRY_MS);
      return keep;
    })().finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
  }
  return pending;
}

async function lookUp(platform: AvatarPlatform, name: string, deps: AvatarDeps): Promise<Avatar | null> {
  const src = avatarInPage(platform, await deps.fetchText(profileUrl(platform, name)));
  return src ? deps.fetchImage(src) : null;
}

export const liveAvatarDeps: AvatarDeps = {
  // The same reader recipe imports use.
  fetchText: (url) => fetchPage(url, AbortSignal.timeout(8000)),
  async fetchImage(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'error' });
    const mime = res.headers.get('content-type')?.split(';')[0].trim() ?? '';
    if (!res.ok || !/^image\/(jpeg|png|webp|gif|heic)$/.test(mime)) return null;
    const data = Buffer.from(await res.arrayBuffer());
    return data.length > 0 && data.length <= MAX_BYTES ? { mime, data } : null;
  },
};
