import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

/**
 * A4 "Whole account": the latest posts of a creator, a page at a time. Behind an interface because
 * how we may list an account's posts (official APIs, a provider, only creators who agreed) is an
 * open question in the spec; the default reads the public profile with yt-dlp.
 */

/** Posts per page: platform rate limits, predictable parsing cost, and few enough to look over. */
export const IMPORT_BATCH = 25;

export const ACCOUNT_PLATFORMS = ['tiktok', 'instagram', 'youtube'] as const;
export type AccountPlatform = (typeof ACCOUNT_PLATFORMS)[number];

export type AccountPost = {
  /** The platform's own post id. */
  id: string;
  url: string;
  caption: string;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  postedAt: string | null;
};

export type AccountPage = { posts: AccountPost[]; nextCursor: string | null };

export type AccountPosts = (platform: AccountPlatform, handle: string, cursor: string | null) => Promise<AccountPage>;

export class AccountPostsError extends Error {}

export function profileUrl(platform: AccountPlatform, handle: string): string {
  const h = handle.replace(/^@/, '');
  if (platform === 'tiktok') return `https://www.tiktok.com/@${h}`;
  if (platform === 'youtube') return `https://www.youtube.com/@${h}/shorts`;
  return `https://www.instagram.com/${h}/`;
}

/** "@Maya.Cooks " → "maya.cooks"; null for anything that isn't a plain handle. */
export function cleanHandle(handle: string): string | null {
  const h = handle.trim().replace(/^@/, '').toLowerCase();
  return /^[\w.-]{1,60}$/.test(h) ? h : null;
}

const run = promisify(execFile);

/** Lists posts with yt-dlp's flat playlist mode: ids, captions and thumbnails, no downloads. */
export const ytDlpAccountPosts: AccountPosts = async (platform, handle, cursor) => {
  const start = Math.max(0, Number(cursor ?? 0) || 0);
  let stdout: string;
  try {
    ({ stdout } = await run(
      'yt-dlp',
      [
        '--flat-playlist',
        '-J',
        '--playlist-items',
        `${start + 1}:${start + IMPORT_BATCH}`,
        '--no-warnings',
        profileUrl(platform, handle),
      ],
      { timeout: 60_000, maxBuffer: 20 * 1024 * 1024 },
    ));
  } catch (err) {
    const stderr = String((err as { stderr?: string }).stderr ?? (err as Error).message);
    throw new AccountPostsError(
      /login|private|sign in/i.test(stderr)
        ? 'This account needs a login to list its posts'
        : /not found|404|unavailable/i.test(stderr)
          ? 'No such account'
          : `Couldn’t list the posts (${stderr.split('\n').find((l) => l.trim()) ?? 'unknown error'})`,
    );
  }
  const data = JSON.parse(stdout) as { entries?: Record<string, unknown>[] };
  const posts = (data.entries ?? []).flatMap((e): AccountPost[] => {
    const id = typeof e.id === 'string' ? e.id : null;
    const url = typeof e.url === 'string' ? e.url : typeof e.webpage_url === 'string' ? e.webpage_url : null;
    if (!id || !url) return [];
    const thumbs = Array.isArray(e.thumbnails) ? (e.thumbnails as { url?: string }[]) : [];
    return [
      {
        id,
        url: url.startsWith('http') ? url : platform === 'youtube' ? `https://www.youtube.com/shorts/${id}` : url,
        caption: String(e.description ?? e.title ?? ''),
        thumbnailUrl: typeof e.thumbnail === 'string' ? e.thumbnail : (thumbs.at(-1)?.url ?? null),
        durationSeconds: typeof e.duration === 'number' ? e.duration : null,
        postedAt: typeof e.timestamp === 'number' ? new Date(e.timestamp * 1000).toISOString() : null,
      },
    ];
  });
  return { posts, nextCursor: posts.length === IMPORT_BATCH ? String(start + IMPORT_BATCH) : null };
};

let source: AccountPosts = ytDlpAccountPosts;

/** The account lister in use; tests swap in a fake. */
export const accountPosts: AccountPosts = (platform, handle, cursor) => source(platform, handle, cursor);
export function useAccountPosts(impl: AccountPosts | null) {
  source = impl ?? ytDlpAccountPosts;
}

const RECIPE_WORDS =
  /\b(recipe|ingredients?|tbsp|tsp|tablespoons?|teaspoons?|cups?|grams?|\d+\s?(g|ml|oz|lb)|bake|baked|roast|fry|fried|air ?fryer|simmer|boil|saut[eé]|marinate|whisk|stir|oven|minutes?|mins?|serves|servings|dinner|lunch|breakfast|meal ?prep|salad|soup|pasta|chicken|beef|salmon|tofu|rice|cake|cookies?|bread|sauce|dough|dessert)\b/i;
const NOT_RECIPE =
  /\b(vlog|haul|giveaway|q ?& ?a|storytime|day in (my|the) life|grwm|get ready with me|unboxing|outfit|try ?on|review of|reacting|reaction|announcement|tour)\b/i;

/**
 * Cheap guess, no model: a caption that talks about something other than food, or says nothing
 * about cooking at all, is probably not a recipe. An empty caption isn't judged (the video may be).
 */
export function looksLikeNoRecipe(caption: string): boolean {
  const c = caption.trim();
  if (!c) return false;
  if (RECIPE_WORDS.test(c)) return false;
  return NOT_RECIPE.test(c) || c.length < 120;
}
