import type { Platform } from '@dinnershelf/shared';

import { parsePage, type PageContent } from './website';

/**
 * "Full recipe on my site, link in bio": find the creator's website from the caption or their
 * public profile, then find the recipe on that site by the dish name.
 */
export type SiteDeps = { fetchPage: (url: URL) => Promise<string> };

export const SOCIAL =
  /(^|\.)(tiktok|instagram|youtube|youtu|facebook|fb|twitter|x|threads|pinterest|snapchat|whatsapp|telegram|t)\.[a-z]+$/i;

/** Link-in-bio pages that list the creator's links. */
const AGGREGATOR =
  /(^|\.)(linktr\.ee|beacons\.ai|stan\.store|lnk\.bio|linkin\.bio|campsite\.bio|tap\.bio|bio\.site|msha\.ke|hoo\.be|komi\.io|flow\.page|snipfeed\.co|linkbio\.co|taplink\.cc|carrd\.co)$/i;

/** Shops, affiliate links, apps and CDNs: never where the recipe is. */
const NOT_A_SITE =
  /(^|\.)(amazon\.[a-z.]+|amzn\.to|ltk\.app|shopltk\.com|liketoknow\.it|shopmy\.us|etsy\.com|apple\.com|spotify\.com|google\.com|patreon\.com|gofundme\.com|paypal\.com|cash\.app|venmo\.com|substack\.com|gstatic\.com|googleapis\.com|cloudfront\.net|cloudflare\.com|jsdelivr\.net|w3\.org|schema\.org|gmail\.com|ytimg\.com|ggpht\.com|tiktokcdn\.com|ttwstatic\.com)$/i;

const ASSET = /\.(png|jpe?g|gif|webp|svg|ico|css|js|mjs|json|woff2?|ttf|mp4|m3u8)(\?|$)/i;

/** The caption says the full recipe is somewhere else: on the creator's site or behind the bio link. */
const POINTS_ELSEWHERE = [
  /\b(link|recipes?)\b[^.\n]{0,40}\b(bio|profile)\b/i,
  /\b(bio|profile)\b[^.\n]{0,20}\blink\b/i,
  /\bon (my|the) (web)?(site|blog)\b/i,
  /\b(full|printable|written|complete) recipe\b/i,
  /\brecipe (is |are )?(up |now |live )?(on|at) /i,
  /\b(blog|website)\b[^.\n]{0,25}\blink/i,
  /(в|на) (шапке|био|профиле|сайте|блоге)/i,
  /ссылк[аиеу][^.\n]{0,20}(в|на) (шапке|био|профиле)/i,
  /\b(receta|recette|rezept)\b[^.\n]{0,40}\b(bio|blog|web|site|link)/i,
];

export function pointsToSite(caption: string): boolean {
  return POINTS_ELSEWHERE.some((re) => re.test(caption));
}

/** Words that tell recipes apart: "Air Fryer Paprika Chicken" → air, fryer, paprika, chicken. */
const STOP = new Set(
  'the and with recipe recipes easy best how make made for you your our this that from homemade quick simple healthy ever minute minutes style'.split(
    ' ',
  ),
);
export function dishWords(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .split(/[^a-z0-9а-яё]+/)
      .filter((w) => w.length >= 3 && !STOP.has(w))
      .map((w) => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w)),
  );
}

/** Share of the dish's words found in the text (a page title or a URL slug). */
export function matchScore(dish: string, text: string): number {
  const want = dishWords(dish);
  if (want.size === 0) return 0;
  const have = dishWords(text);
  let hit = 0;
  for (const w of want) if (have.has(w)) hit++;
  return hit / want.size;
}

const CANDIDATE_MIN = 0.6;
const RECIPE_MIN = 0.5;

function toUrl(href: string, base?: URL): URL | null {
  try {
    const u = new URL(href.replace(/\\\//g, '/').replace(/\\u002[fF]/g, '/').replace(/&amp;/g, '&'), base);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null;
  } catch {
    return null;
  }
}

export function isSite(u: URL): boolean {
  const host = u.hostname.toLowerCase();
  return !SOCIAL.test(host) && !NOT_A_SITE.test(host) && !AGGREGATOR.test(host) && !ASSET.test(u.pathname);
}

/** Domains written without https:// in a caption or bio: "cookwithmaya.com". */
export function bareDomains(text: string): URL[] {
  const out: URL[] = [];
  for (const m of text.matchAll(/(?<![@\w./-])((?:[a-z0-9-]+\.)+(?:com|net|org|co|blog|kitchen|recipes|food|cooking|ca|uk|au|de|fr|es|it|io|me|tv))(\/[^\s)]*)?/gi)) {
    const u = toUrl(`https://${m[1]}${m[2] ?? ''}`);
    if (u) out.push(u);
  }
  return out;
}

/** Every link in a block of text or HTML, including JSON-escaped ones. */
function linksIn(text: string, base?: URL): URL[] {
  const out: URL[] = [];
  for (const m of text.matchAll(/https?:(?:\/\/|\\\/\\\/|\\u002[fF]\\u002[fF])[^\s"'<>)\]]+/gi)) {
    const u = toUrl(m[0], base);
    if (u) out.push(u);
  }
  return out;
}

/** Links on the creator's public profile: the TikTok bio link, YouTube channel links. */
export async function profileLinks(platform: Platform, handle: string | null, deps: SiteDeps): Promise<URL[]> {
  const name = handle?.replace(/^@/, '');
  if (!name || !/^[\w.-]+$/.test(name)) return [];
  if (platform === 'tiktok') {
    const html = await deps.fetchPage(new URL(`https://www.tiktok.com/@${name}`));
    const json = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
    if (!json) return [];
    const user = (JSON.parse(json) as any)?.__DEFAULT_SCOPE__?.['webapp.user-detail']?.userInfo?.user ?? {};
    const out: URL[] = [];
    const bio = typeof user.bioLink?.link === 'string' ? toUrl(user.bioLink.link) : null;
    if (bio) out.push(bio);
    if (typeof user.signature === 'string') out.push(...linksIn(user.signature), ...bareDomains(user.signature));
    return out;
  }
  if (platform === 'youtube') {
    const html = await deps.fetchPage(new URL(`https://www.youtube.com/@${name}/about`));
    const out: URL[] = [];
    for (const m of html.matchAll(/"link":\{"content":"([^"]+)"/g)) {
      const u = toUrl(m[1].startsWith('http') ? m[1] : `https://${m[1]}`);
      if (u) out.push(u);
    }
    return out;
  }
  // Instagram profiles need a login to read; the caption and the handle are what we have.
  return [];
}

type Candidate = { url: URL; title: string };

/** Sorts possible recipe pages so the best match for the dish comes first. */
function ranked(dish: string, items: Candidate[]): URL[] {
  const seen = new Set<string>();
  return items
    .map((c) => ({ url: c.url, score: Math.max(matchScore(dish, c.title), matchScore(dish, c.url.pathname)) }))
    .filter((c) => c.score >= CANDIDATE_MIN)
    .sort((a, b) => b.score - a.score)
    .map((c) => c.url)
    .filter((u) => {
      const key = u.origin + u.pathname.replace(/\/$/, '');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** Search the site the ways most food blogs allow: WordPress search, the ?s= page, the sitemap. */
async function searchSite(origin: URL, dish: string, deps: SiteDeps): Promise<URL[]> {
  const words = [...dishWords(dish)];
  if (words.length === 0) return [];
  const q = encodeURIComponent(words.join(' '));

  try {
    const body = await deps.fetchPage(new URL(`/wp-json/wp/v2/search?search=${q}&per_page=10`, origin));
    const rows = JSON.parse(body) as { title?: unknown; url?: unknown }[];
    if (Array.isArray(rows)) {
      const found = ranked(
        dish,
        rows.flatMap((r) => {
          const url = typeof r.url === 'string' ? toUrl(r.url) : null;
          return url ? [{ url, title: typeof r.title === 'string' ? r.title : '' }] : [];
        }),
      );
      if (found.length) return found;
    }
  } catch {
    // Not WordPress, or search is off.
  }

  try {
    const html = await deps.fetchPage(new URL(`/?s=${q}`, origin));
    const items: Candidate[] = [];
    for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      const url = toUrl(m[1], origin);
      if (url && url.hostname === origin.hostname) items.push({ url, title: m[2].replace(/<[^>]+>/g, ' ') });
    }
    const found = ranked(dish, items);
    if (found.length) return found;
  } catch {
    // No search page.
  }

  try {
    let xml = await deps.fetchPage(new URL('/sitemap.xml', origin));
    const locs = (s: string) => [...s.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]);
    if (/<sitemapindex/i.test(xml)) {
      const parts = locs(xml);
      const posts = parts.filter((p) => /post|recipe/i.test(p));
      const pick = (posts.length ? posts : parts).slice(0, 3);
      xml = (await Promise.all(pick.map((p) => deps.fetchPage(new URL(p)).catch(() => '')))).join('\n');
    }
    return ranked(
      dish,
      locs(xml).flatMap((l) => {
        const url = toUrl(l);
        return url ? [{ url, title: '' }] : [];
      }),
    );
  } catch {
    return [];
  }
}

function recipeName(page: PageContent): string {
  try {
    const data = JSON.parse(page.recipeJsonLd ?? '') as { name?: unknown } | { name?: unknown }[];
    const first = Array.isArray(data) ? data[0] : data;
    return typeof first?.name === 'string' ? first.name : '';
  } catch {
    return '';
  }
}

/** A recipe page that really is this dish: structured recipe data with a matching name. */
async function recipePage(url: URL, dish: string, deps: SiteDeps): Promise<PageContent | null> {
  try {
    const page = parsePage(await deps.fetchPage(url));
    if (!page.recipeJsonLd) return null;
    const name = recipeName(page) || page.title || '';
    return matchScore(dish, name) >= RECIPE_MIN || matchScore(dish, url.pathname) >= CANDIDATE_MIN ? page : null;
  } catch {
    return null;
  }
}

export type CreatorSiteInput = {
  caption: string;
  platform: Platform;
  handle: string | null;
  /** The dish, as the caption or video names it. */
  dish: string;
};

/** The creator's own page for this recipe, or null. Gives up after `budgetMs`. */
export async function findOnCreatorSite(
  input: CreatorSiteInput,
  deps: SiteDeps,
  budgetMs = 35_000,
): Promise<{ url: URL; page: PageContent } | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), budgetMs);
  });
  try {
    return await Promise.race([search(input, deps), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function search({ caption, platform, handle, dish }: CreatorSiteInput, deps: SiteDeps) {
  if (dishWords(dish).size === 0) return null;

  // Links the creator gave: in the caption first, then on the profile.
  const given = [...linksIn(caption), ...bareDomains(caption)];
  if (!given.some(isSite)) given.push(...(await profileLinks(platform, handle, deps).catch(() => [])));

  const pages: URL[] = [];
  const origins: URL[] = [];
  const addSite = (u: URL) => {
    if (!isSite(u)) return;
    if (u.pathname.length > 1) pages.push(u);
    const origin = new URL(u.origin);
    if (!origins.some((o) => o.hostname.replace(/^www\./, '') === origin.hostname.replace(/^www\./, '')))
      origins.push(origin);
  };
  for (const u of given) {
    if (AGGREGATOR.test(u.hostname)) {
      const html = await deps.fetchPage(u).catch(() => '');
      for (const l of linksIn(html, u)) addSite(l);
    } else {
      addSite(u);
    }
  }

  // Instagram, or nothing found: try handle.com when that site links back to the same handle.
  const name = handle?.replace(/^@/, '').toLowerCase();
  if (origins.length === 0 && name && name.length >= 5 && !/^\d+$/.test(name)) {
    const guess = new URL(`https://www.${name.replace(/[._]/g, '')}.com`);
    const home = await deps.fetchPage(guess).catch(() => '');
    const links = new RegExp(`(instagram\\.com|tiktok\\.com|youtube\\.com)/@?${name.replace(/\./g, '\\.')}\\b`, 'i');
    if (links.test(home)) origins.push(guess);
  }

  // A link straight to the recipe beats searching for it.
  for (const u of ranked(dish, pages.map((url) => ({ url, title: '' }))).slice(0, 2)) {
    const page = await recipePage(u, dish, deps);
    if (page) return { url: u, page };
  }
  for (const origin of origins.slice(0, 2)) {
    for (const u of (await searchSite(origin, dish, deps)).slice(0, 3)) {
      const page = await recipePage(u, dish, deps);
      if (page) return { url: u, page };
    }
  }
  return null;
}
