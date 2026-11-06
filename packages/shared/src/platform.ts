import type { SourcePlatform } from './recipe';

export type Platform = Extract<SourcePlatform, 'tiktok' | 'instagram' | 'youtube' | 'pinterest' | 'website'>;

const HOSTS: [RegExp, Platform][] = [
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
  [/(^|\.)pinterest\.[a-z.]+$|(^|\.)pin\.it$/, 'pinterest'],
];

/** Platforms where the recipe usually lives in a video and its caption. */
export const VIDEO_PLATFORMS: Platform[] = ['tiktok', 'instagram', 'youtube'];

export class ImportInputError extends Error {}

/**
 * Accepts what people paste: bare domains, share text with a link inside, tracking parameters.
 * Returns a normalized https URL or throws ImportInputError.
 */
export function parseRecipeUrl(input: string): URL {
  const match = input.match(/https?:\/\/\S+/i) ?? input.trim().match(/^[\w-]+(\.[\w-]+)+\S*$/);
  if (!match) throw new ImportInputError('No link found');
  // "Https://…" after iOS autocapitalization is still a link with a scheme.
  const raw = /^https?:\/\//i.test(match[0]) ? match[0] : `https://${match[0]}`;

  let url: URL;
  try {
    url = new URL(raw.replace(/[),.;]+$/, ''));
  } catch {
    throw new ImportInputError('Not a valid link');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new ImportInputError('Only web links are supported');
  if (isPrivateHost(url.hostname)) throw new ImportInputError('Not a public link');

  // Rebuilt from parts rather than through setters: React Native's URL class is read-only.
  const query = url.search
    .replace(/^\?/, '')
    .split('&')
    .filter((pair) => pair && !TRACKING_PARAM.test(safeDecode(pair.split('=')[0])))
    .join('&');
  const port = url.port ? `:${url.port}` : '';
  return new URL(`https://${url.hostname.toLowerCase()}${port}${url.pathname}${query ? `?${query}` : ''}`);
}

const TRACKING_PARAM = /^(utm_|fbclid|igsh|igshid|si$|_r$|_t$|is_from_webapp|sender_device)/i;

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function detectPlatform(url: URL): Platform {
  const host = url.hostname.toLowerCase();
  for (const [re, platform] of HOSTS) if (re.test(host)) return platform;
  return 'website';
}

/** Blocks requests to the server's own network (SSRF). DNS rebinding is handled at fetch time. */
export function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (!h.includes('.') && !h.includes(':')) return true;
  const v4 = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (h.includes(':')) return h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80');
  return false;
}
