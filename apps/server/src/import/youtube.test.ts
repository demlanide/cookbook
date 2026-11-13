import { afterEach, describe, expect, it, vi } from 'vitest';

import { mediaErrorKind } from './media';
import { isoDurationSeconds, youtubeInfo, youtubeVideoId } from './youtube';

const u = (s: string) => new URL(s);

describe('YouTube links', () => {
  it('finds the video id in every kind of link', () => {
    expect(youtubeVideoId(u('https://youtube.com/shorts/0nviEoQNNgo?si=x'))).toBe('0nviEoQNNgo');
    expect(youtubeVideoId(u('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30'))).toBe('dQw4w9WgXcQ');
    expect(youtubeVideoId(u('https://youtu.be/dQw4w9WgXcQ'))).toBe('dQw4w9WgXcQ');
    expect(youtubeVideoId(u('https://m.youtube.com/live/dQw4w9WgXcQ'))).toBe('dQw4w9WgXcQ');
    expect(youtubeVideoId(u('https://www.youtube.com/@channel'))).toBeNull();
  });

  it('reads ISO durations', () => {
    expect(isoDurationSeconds('PT1M5S')).toBe(65);
    expect(isoDurationSeconds('PT45S')).toBe(45);
    expect(isoDurationSeconds('PT1H2M')).toBe(3720);
    expect(isoDurationSeconds(undefined)).toBeNull();
  });

  it('tells a server turned away apart from a private video', () => {
    expect(mediaErrorKind('ERROR: [youtube] x: Sign in to confirm you’re not a bot. Use --cookies')).toBe('failed');
    expect(mediaErrorKind('ERROR: Private video. Sign in if you have been granted access')).toBe('private');
  });
});

describe('YouTube Data API', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('takes the description, channel handle and thumbnail from the API', async () => {
    vi.stubEnv('YOUTUBE_API_KEY', 'test-key');
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const href = String(input);
      expect(href).toContain('key=test-key');
      const body = href.includes('/videos?')
        ? {
            items: [
              {
                snippet: {
                  title: 'Crispy Rice Salad',
                  description: 'Ingredients: 2 cups rice…',
                  channelId: 'UC1',
                  publishedAt: '2026-10-01T10:00:00Z',
                  thumbnails: { high: { url: 'https://i.ytimg.com/vi/x/hq.jpg' } },
                },
                contentDetails: { duration: 'PT58S' },
                statistics: { viewCount: '12345' },
              },
            ],
          }
        : { items: [{ snippet: { customUrl: '@maya.cooks' } }] };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    expect(await youtubeInfo(u('https://youtube.com/shorts/0nviEoQNNgo'), fetchImpl as typeof fetch)).toEqual({
      caption: 'Ingredients: 2 cups rice…',
      title: 'Crispy Rice Salad',
      author: '@maya.cooks',
      thumbnailUrl: 'https://i.ytimg.com/vi/x/hq.jpg',
      durationSeconds: 58,
      canonicalUrl: 'https://www.youtube.com/shorts/0nviEoQNNgo',
      viewCount: 12345,
      postedAt: '2026-10-01T10:00:00Z',
    });
  });

  it('says not found for an unknown video, and steps aside without a key', async () => {
    vi.stubEnv('YOUTUBE_API_KEY', 'test-key');
    const empty = vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200 }));
    expect(await youtubeInfo(u('https://youtu.be/dQw4w9WgXcQ'), empty as typeof fetch)).toBe('not_found');
    vi.stubEnv('YOUTUBE_API_KEY', '');
    expect(await youtubeInfo(u('https://youtu.be/dQw4w9WgXcQ'), empty as typeof fetch)).toBeNull();
  });
});
