import { describe, expect, it } from 'vitest';

import { createApp } from './app';
import { avatarInPage, getAvatar, type AvatarDeps } from './avatars';
import { openDb } from './db';

const TIKTOK_PAGE =
  '<script>{"user":{"avatarLarger":"https:\\u002F\\u002Fp16-common-sign.tiktokcdn.com\\u002Fabc.jpeg?x=1&y=2"}}</script>';
const IG_PAGE = '<meta property="og:image" content="https://scontent.cdninstagram.com/v/pic.jpg?a=1&amp;b=2" />';

function fakeWeb(pages: Record<string, string>) {
  const seen: string[] = [];
  const deps: AvatarDeps = {
    async fetchText(url) {
      seen.push(url.href);
      if (!(url.href in pages)) throw new Error('404');
      return pages[url.href];
    },
    async fetchImage(url) {
      seen.push(url.href);
      return { mime: 'image/jpeg', data: Buffer.from(`img:${url.hostname}`) };
    },
  };
  return { deps, seen };
}

describe('creator avatars', () => {
  it('reads the picture from TikTok and Instagram pages, only from their image hosts', () => {
    expect(avatarInPage('tiktok', TIKTOK_PAGE)?.href).toBe('https://p16-common-sign.tiktokcdn.com/abc.jpeg?x=1&y=2');
    expect(avatarInPage('instagram', IG_PAGE)?.href).toBe('https://scontent.cdninstagram.com/v/pic.jpg?a=1&b=2');
    expect(avatarInPage('instagram', '<meta property="og:image" content="https://evil.example/x.jpg">')).toBeNull();
    expect(avatarInPage('youtube', '<html></html>')).toBeNull();
  });

  it('keeps the picture, and waits a day before looking again after a miss', async () => {
    const db = openDb(':memory:');
    const { deps, seen } = fakeWeb({ 'https://www.tiktok.com/@maya.cooks': TIKTOK_PAGE });
    const t0 = Date.now();

    const a = await getAvatar(db, 'tiktok', '@Maya.Cooks', deps, t0);
    expect(a?.data.toString()).toBe('img:p16-common-sign.tiktokcdn.com');
    await getAvatar(db, 'tiktok', 'maya.cooks', deps, t0 + 3600_000);
    expect(seen).toHaveLength(2);

    expect(await getAvatar(db, 'instagram', 'nobody', deps, t0)).toBeNull();
    expect(await getAvatar(db, 'instagram', 'nobody', deps, t0 + 3600_000)).toBeNull();
    expect(seen.filter((u) => u.includes('instagram'))).toHaveLength(1);
    await getAvatar(db, 'instagram', 'nobody', deps, t0 + 25 * 3600_000);
    expect(seen.filter((u) => u.includes('instagram'))).toHaveLength(2);

    expect(await getAvatar(db, 'tiktok', '../etc', deps, t0)).toBeNull();
  });

  it('serves the image, or 404 so the app shows an initial', async () => {
    const { deps } = fakeWeb({ 'https://www.instagram.com/skinnytaste/': IG_PAGE });
    const app = createApp({ avatarDeps: deps });
    const ok = await app.request('/discover/creators/instagram/skinnytaste/avatar');
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/jpeg');
    expect((await app.request('/discover/creators/instagram/ghost/avatar')).status).toBe(404);
    expect((await app.request('/discover/creators/website/skinnytaste/avatar')).status).toBe(404);
  });
});
