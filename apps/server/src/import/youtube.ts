import type { PostInfo } from './media';

/**
 * YouTube's own Data API for a video's title, description, channel and thumbnail. YouTube asks
 * servers like ours to "confirm you're not a bot" when yt-dlp reads a page, but the API answers;
 * and many Shorts keep the recipe, or a link to it, in the description.
 */

/** Read each time, so tests and a changed .env don't need a restart. */
const apiKey = () => process.env.YOUTUBE_API_KEY?.trim() || null;

export const youtubeApiReady = () => apiKey() !== null;

/** The video id from watch?v=, youtu.be/, /shorts/, /live/ and /embed/ links. */
export function youtubeVideoId(url: URL): string | null {
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  const id =
    host === 'youtu.be'
      ? url.pathname.split('/')[1]
      : (url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]+)/)?.[1]);
  return id && /^[\w-]{6,20}$/.test(id) ? id : null;
}

/** "PT1M5S" → 65. */
export function isoDurationSeconds(iso: string | undefined): number | null {
  const m = iso?.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return null;
  const [, d, h, min, s] = m.map((x) => Number(x ?? 0));
  return ((d * 24 + h) * 60 + min) * 60 + s;
}

type Fetch = typeof fetch;

/** Null when there's no key, it isn't a video link, or the API didn't answer: the caller falls back to yt-dlp. */
export async function youtubeInfo(url: URL, fetchImpl: Fetch = fetch): Promise<PostInfo | 'not_found' | null> {
  const key = apiKey();
  const id = youtubeVideoId(url);
  if (!key || !id) return null;
  const api = (path: string, params: Record<string, string>) =>
    fetchImpl(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...params, key })}`, {
      signal: AbortSignal.timeout(10_000),
    }).then((r) => (r.ok ? (r.json() as Promise<{ items?: Record<string, any>[] }>) : null));
  try {
    const videos = await api('videos', { part: 'snippet,contentDetails,statistics', id });
    if (!videos) return null;
    const v = videos.items?.[0];
    if (!v) return 'not_found';
    const sn = v.snippet ?? {};
    // The channel's @handle, as yt-dlp gives it; one more unit of quota.
    const channel = sn.channelId ? await api('channels', { part: 'snippet', id: sn.channelId }) : null;
    const handle = (channel?.items?.[0]?.snippet?.customUrl as string | undefined)?.replace(/^@/, '') ?? null;
    const thumbs = sn.thumbnails ?? {};
    const thumb = thumbs.maxres ?? thumbs.standard ?? thumbs.high ?? thumbs.medium ?? thumbs.default;
    const isShort = /\/shorts\//.test(url.pathname);
    return {
      caption: typeof sn.description === 'string' ? sn.description : '',
      title: typeof sn.title === 'string' ? sn.title : null,
      author: handle && /^[\w.-]{2,40}$/.test(handle) ? `@${handle}` : null,
      thumbnailUrl: typeof thumb?.url === 'string' ? thumb.url : null,
      durationSeconds: isoDurationSeconds(v.contentDetails?.duration),
      canonicalUrl: isShort ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
      viewCount: v.statistics?.viewCount ? Number(v.statistics.viewCount) : null,
      postedAt: typeof sn.publishedAt === 'string' ? sn.publishedAt : null,
    };
  } catch {
    return null;
  }
}
