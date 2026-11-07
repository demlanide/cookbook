import { lookup } from 'node:dns/promises';

import { isPrivateHost } from '@dinnershelf/shared';

const MAX_HTML_BYTES = 3_000_000;
const MAX_TEXT_CHARS = 20_000;

export type PageContent = {
  title: string | null;
  siteName: string | null;
  author: string | null;
  imageUrl: string | null;
  /** schema.org Recipe objects found in the page, as JSON text. */
  recipeJsonLd: string | null;
  /** Visible text, trimmed, for pages without structured data. */
  text: string;
};

export class FetchError extends Error {
  constructor(
    message: string,
    readonly kind: 'blocked' | 'not_found' | 'unreachable',
  ) {
    super(message);
  }
}

/** Fetches a public web page, refusing private addresses even after redirects. */
export async function fetchPage(url: URL, signal?: AbortSignal): Promise<string> {
  let current = url;
  for (let hop = 0; hop < 5; hop++) {
    await assertPublic(current);
    const res = await fetch(current, {
      redirect: 'manual',
      signal,
      headers: {
        'user-agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        accept: 'text/html,application/xhtml+xml',
        'accept-language': 'en-US,en;q=0.9',
      },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location')!, current);
      continue;
    }
    if (res.status === 404 || res.status === 410) throw new FetchError(`Page not found (${res.status})`, 'not_found');
    if (res.status === 401 || res.status === 403 || res.status === 429)
      throw new FetchError(`Site refused (${res.status})`, 'blocked');
    if (!res.ok) throw new FetchError(`HTTP ${res.status}`, 'unreachable');
    const buf = await res.arrayBuffer();
    return new TextDecoder().decode(buf.slice(0, MAX_HTML_BYTES));
  }
  throw new FetchError('Too many redirects', 'unreachable');
}

export async function assertPublic(url: URL) {
  if (isPrivateHost(url.hostname)) throw new FetchError('Private address', 'blocked');
  const addrs = await lookup(url.hostname, { all: true }).catch(() => {
    throw new FetchError('Host not found', 'not_found');
  });
  if (addrs.some((a) => isPrivateHost(a.address))) throw new FetchError('Private address', 'blocked');
}

export function parsePage(html: string): PageContent {
  const meta = (prop: string) => {
    const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i');
    const tag = html.match(re)?.[0];
    return tag ? decodeEntities(tag.match(/content=["']([^"']*)["']/i)?.[1] ?? '') || null : null;
  };

  const recipes: unknown[] = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      collectRecipes(JSON.parse(m[1].trim()), recipes);
    } catch {
      // Broken JSON-LD is common; the visible text is the fallback.
    }
  }

  const text = decodeEntities(
    html
      .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>|<\/(p|li|h\d|div|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\f\r]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
    .slice(0, MAX_TEXT_CHARS);

  const title = meta('og:title') ?? html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() ?? null;
  return {
    title: title ? decodeEntities(title) : null,
    siteName: meta('og:site_name'),
    author: meta('author') ?? meta('article:author'),
    imageUrl: meta('og:image'),
    recipeJsonLd: recipes.length ? JSON.stringify(recipes.length === 1 ? recipes[0] : recipes) : null,
    text,
  };
}

function collectRecipes(node: unknown, out: unknown[]) {
  if (Array.isArray(node)) {
    for (const n of node) collectRecipes(n, out);
    return;
  }
  if (!node || typeof node !== 'object') return;
  const obj = node as Record<string, unknown>;
  const type = obj['@type'];
  if (type === 'Recipe' || (Array.isArray(type) && type.includes('Recipe'))) out.push(obj);
  if (obj['@graph']) collectRecipes(obj['@graph'], out);
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}
