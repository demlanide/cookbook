import {
  detectPlatform,
  ImportInputError,
  parseRecipeUrl,
  SOURCE_LABEL,
  VIDEO_PLATFORMS,
  type ImportErrorCode,
  type ImportResponse,
  type ImportVia,
  type Platform,
} from '@dinnershelf/shared';

import { findOnCreatorSite, isSite, pointsToSite } from './creator-site';
import { extractRecipe, toDraftParts, type Extraction, type ExtractInput } from './extract';
import { getPostInfo, MediaError, readVideo, type PostInfo, type VideoEvidence } from './media';
import { fetchPage, FetchError, parsePage, type PageContent } from './website';

export type ImportResult = ImportResponse;

/** Everything that touches the network or the model, swappable in tests. */
export type ImportDeps = {
  fetchPage: (url: URL) => Promise<string>;
  getPostInfo: (url: URL) => Promise<PostInfo>;
  readVideo: (url: URL, durationSeconds: number | null) => Promise<VideoEvidence>;
  extract: (input: ExtractInput) => Promise<Extraction>;
};

export const liveDeps: ImportDeps = {
  fetchPage: (url) => fetchPage(url, AbortSignal.timeout(20_000)),
  getPostInfo,
  readVideo,
  extract: extractRecipe,
};

export async function importRecipe(input: string, deps: ImportDeps = liveDeps): Promise<ImportResult> {
  let url: URL;
  try {
    url = parseRecipeUrl(input);
  } catch (err) {
    if (err instanceof ImportInputError) return fail('invalid_link', err.message);
    throw err;
  }
  const platform = detectPlatform(url);
  try {
    return VIDEO_PLATFORMS.includes(platform)
      ? await fromVideoPost(url, platform, deps)
      : await fromWebsite(url, platform, deps);
  } catch (err) {
    if (err instanceof MediaError) return fail(err.kind, err.message);
    if (err instanceof FetchError) return fail(err.kind === 'not_found' ? 'not_found' : 'unsupported', err.message);
    return fail('failed', err instanceof Error ? err.message : String(err));
  }
}

async function fromWebsite(url: URL, platform: Platform, deps: ImportDeps): Promise<ImportResult> {
  const page = parsePage(await deps.fetchPage(url));
  const x = await deps.extract({
    sourceLabel: `${SOURCE_LABEL[platform]} page ${url.hostname}`,
    texts: pageTexts(page),
  });
  if (x.status !== 'recipe') return fail('no_recipe', 'No recipe on this page');
  return done(
    x,
    { platform, url, author: page.siteName ?? page.author ?? url.hostname.replace(/^www\./, '') },
    page.imageUrl,
    'page',
  );
}

async function fromVideoPost(url: URL, platform: Platform, deps: ImportDeps): Promise<ImportResult> {
  const post = await deps.getPostInfo(url);
  const source = { platform, url: canonical(post.canonicalUrl) ?? url, author: post.author };
  const label = `${SOURCE_LABEL[platform]} post${post.author ? ` by ${post.author}` : ''}`;
  const captionTexts = [
    { label: 'post_title', body: post.title && post.title !== post.caption ? post.title : '' },
    { label: 'caption', body: post.caption },
  ];

  // 1. The caption. Most creators who write the recipe down put it here.
  const fromCaption = await deps.extract({ sourceLabel: label, texts: captionTexts });
  const stats = { viewCount: post.viewCount ?? null, postedAt: post.postedAt ?? null };
  if (fromCaption.status === 'recipe') return done(fromCaption, source, post.thumbnailUrl, 'caption', stats);

  // 2. A link in the caption to the creator's own site ("full recipe on my blog").
  const linked = findSiteLink(post.caption);
  if (linked) {
    try {
      const page = parsePage(await deps.fetchPage(linked));
      if (page.recipeJsonLd) {
        const x = await deps.extract({
          sourceLabel: `${label}, linked page ${linked.hostname}`,
          texts: pageTexts(page),
        });
        if (x.status === 'recipe') return done(x, source, post.thumbnailUrl ?? page.imageUrl, 'linked_page', stats);
      }
    } catch {
      // The video itself is still worth trying.
    }
  }

  // 3. The creator's site, when the caption says the recipe lives there ("full recipe linked in bio").
  let siteTried = false;
  const fromSite = async (dish: string) => {
    siteTried = true;
    const hit = await findOnCreatorSite(
      { caption: post.caption, platform, handle: post.author, dish },
      { fetchPage: deps.fetchPage },
    ).catch(() => null);
    if (!hit) return null;
    const x = await deps.extract({
      sourceLabel: `${label}, the creator's site ${hit.url.hostname}`,
      texts: pageTexts(hit.page),
    });
    return x.status === 'recipe' ? done(x, source, post.thumbnailUrl ?? hit.page.imageUrl, 'linked_page', stats) : null;
  };
  if (pointsToSite(post.caption)) {
    const found = await fromSite(dishName(fromCaption.title, post.title, post.caption));
    if (found) return found;
  }

  // 4. The video: what is said and what is written on screen.
  const video = await deps.readVideo(url, post.durationSeconds);
  const fromVideo = await deps.extract({
    sourceLabel: label,
    texts: [...captionTexts, { label: 'speech_transcript', body: video.transcript }],
    frames: video.frames,
  });
  if (fromVideo.status === 'recipe') return done(fromVideo, source, post.thumbnailUrl, 'video', stats);

  // 5. Last try: the video named the dish but left out the amounts; the creator may have it written up.
  if (!siteTried) {
    const found = await fromSite(dishName(fromVideo.title, fromCaption.title, post.title, post.caption));
    if (found) return found;
  }
  return fail('no_recipe', 'No recipe in the caption or the video');
}

/** The dish to look for: the model's best guess, else the post title or the caption's first line. */
function dishName(...options: (string | null | undefined)[]): string {
  for (const o of options) {
    const t = o?.split('\n')[0]?.replace(/#\S+/g, '').trim();
    if (t && !/^untitled/i.test(t)) return t.slice(0, 120);
  }
  return '';
}

function canonical(href: string | null | undefined): URL | null {
  if (!href) return null;
  try {
    return parseRecipeUrl(href);
  } catch {
    return null;
  }
}

function pageTexts(page: PageContent) {
  return page.recipeJsonLd
    ? [
        { label: 'page_title', body: page.title ?? '' },
        { label: 'recipe_structured_data', body: page.recipeJsonLd },
      ]
    : [
        { label: 'page_title', body: page.title ?? '' },
        { label: 'page_text', body: page.text },
      ];
}

/** First link in a caption that points to a regular website rather than another social profile. */
export function findSiteLink(caption: string): URL | null {
  for (const m of caption.matchAll(/https?:\/\/[^\s)]+/gi)) {
    try {
      const u = parseRecipeUrl(m[0]);
      if (isSite(u)) return u;
    } catch {
      // not a usable link
    }
  }
  return null;
}

function done(
  x: Extraction,
  source: { platform: Platform; url: URL; author: string | null },
  thumbnailUrl: string | null,
  via: ImportVia,
  stats: { viewCount: number | null; postedAt: string | null } = { viewCount: null, postedAt: null },
): ImportResult {
  return {
    ok: true,
    via,
    thumbnailUrl,
    stats,
    draft: { ...toDraftParts(x), source: { platform: source.platform, url: source.url.href, author: source.author } },
  };
}

function fail(error: ImportErrorCode, message: string): ImportResult {
  return { ok: false, error, message };
}
