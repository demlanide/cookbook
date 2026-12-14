// What the generated pages share: the site's address, the guide and legal page lists, the store
// buttons, the pieces lifted from shell.html and the structured data about Dinner Shelf itself.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const WEB = path.join(here, '..');
export const PUBLIC = path.join(WEB, 'public');

export const ORIGIN = 'https://dinnershelf.com';
export const APP_STORE_URL = 'https://apps.apple.com/us/app/dinner-shelf-recipe-saver/id6831851047';
export const SUPPORT = 'support@dinnershelf.com';
export const OG_IMAGE = { url: `${ORIGIN}/img/og.jpg`, width: 1200, height: 630, alt: 'Dinner Shelf, the recipe saver app and AI calorie tracker for iPhone' };

/** Every legal page, in the order the footer lists them. */
export const LEGAL = [
  ['terms', 'Terms of Use'],
  ['privacy', 'Privacy Policy'],
  ['health-data', 'Consumer Health Data'],
  ['creators', 'Creators & copyright'],
  ['cookies', 'Cookie Policy'],
  ['delete-account', 'Delete your account'],
];

/** The guide pages built by pages.mjs, in the order the footer lists them. */
export const GUIDES = [
  ['digital-recipe-book-app', 'Digital recipe book'],
  ['recipe-calorie-calculator', 'Recipe calorie calculator'],
  ['save-tiktok-instagram-recipes', 'Save TikTok & Instagram recipes'],
  ['recipe-organizer-app', 'Recipe organizer app'],
  ['grocery-list-from-recipes', 'Grocery list from recipes'],
  ['ai-calorie-tracker', 'AI calorie tracker'],
  ['cook-mode-app', 'Cook mode'],
];

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
export const unesc = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e] ?? m),
  );

/** Width and height of a JPEG, from its frame header. */
export function jpegSize(file) {
  const b = readFileSync(file);
  for (let i = 2; i < b.length; ) {
    const marker = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
    i += 2 + len;
  }
  throw new Error(`${file}: no frame header`);
}

/**
 * Pieces of the homepage shell that other pages reuse as they are: the storage notice (styles,
 * markup, script), the visit analytics, and the Android tester dialog that the Google Play buttons
 * open (styles, markup, script).
 */
export function shellParts() {
  const shell = readFileSync(path.join(here, 'shell.html'), 'utf8');
  const take = (re, what) => {
    const m = shell.match(re);
    if (!m) throw new Error(`shell.html: ${what} not found`);
    return m[0];
  };
  const lines = (re, what) => {
    const css = shell
      .split('\n')
      .filter((l) => re.test(l))
      .join('\n');
    if (!css) throw new Error(`shell.html: ${what} styles not found`);
    return css;
  };
  return {
    consentCss: lines(/^\.consent|^@media \(max-width: 640px\)\{\.consent/, 'consent'),
    notice: take(/<div class="consent"[\s\S]*?<\/div>\s*<\/div>/, 'consent notice'),
    noticeText: take(/<p>We keep[\s\S]*?<\/p>/, 'consent sentence'),
    consentJs: take(/<script>\s*\/\/ Storage notice\.[\s\S]*?<\/script>/, 'storage notice script'),
    analyticsJs: take(/<script>\s*\/\/ Visit analytics[\s\S]*?<\/script>/, 'visit analytics script'),
    testerCss: lines(
      /^dialog\.offer|^dialog\.tester|^@keyframes dsOfferIn|^@media \(prefers-reduced-motion: reduce\)\{dialog\.offer|^\.offer|^\.tester|^@media \(max-width: 640px\)\{(dialog\.tester|\.offer-body)/,
      'tester dialog',
    ),
    testerDialog: take(/<dialog class="offer tester"[\s\S]*?<\/dialog>/, 'tester dialog'),
    testerJs: take(/<script>\s*\/\/ Android testers:[\s\S]*?<\/script>/, 'tester dialog script'),
  };
}

export const ICON = {
  apple:
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"></path></svg>',
  play: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M22.018 13.298l-3.919 2.218-3.515-3.493 3.543-3.521 3.891 2.202a1.49 1.49 0 0 1 0 2.594zM1.337.924a1.486 1.486 0 0 0-.112.568v21.017c0 .217.045.419.124.6l11.155-11.087L1.337.924zm12.207 10.065l3.258-3.238L3.45.195a1.466 1.466 0 0 0-.946-.179l11.04 10.973zm0 2.067l-11 10.933c.298.036.612-.016.906-.183l13.324-7.54-3.23-3.21z"></path></svg>',
};

/** The Google Play button's wording while the Android app is in testing (it opens the tester sign-up). */
export const PLAY = { small: 'Be a tester on', label: 'Be an Android tester on Google Play' };

/** App Store and Google Play buttons, counted by the server under `placement` (^[a-z_]{2,20}$). */
export function storeButtons(placement, cls = 'stores') {
  if (!/^[a-z_]{2,20}$/.test(placement)) throw new Error(`bad placement ${placement}`);
  return `<div class="${cls}">
        <a class="store" href="/go/ios?p=${placement}" aria-label="Download on the App Store">${ICON.apple}<span><small>Download on the</small><b>App Store</b></span></a>
        <a class="store" href="/go/android?p=${placement}" aria-label="${PLAY.label}">${ICON.play}<span><small>${PLAY.small}</small><b>Google Play</b></span></a>
      </div>`;
}

export const ORGANIZATION = {
  '@type': 'Organization',
  '@id': `${ORIGIN}/#organization`,
  name: 'Dinner Shelf',
  legalName: 'GrubGuru',
  url: `${ORIGIN}/`,
  logo: { '@type': 'ImageObject', url: `${ORIGIN}/icon-512.png`, width: 512, height: 512 },
  email: SUPPORT,
  address: { '@type': 'PostalAddress', addressLocality: 'Vancouver', addressRegion: 'BC', addressCountry: 'CA' },
};

export const WEBSITE = {
  '@type': 'WebSite',
  '@id': `${ORIGIN}/#website`,
  url: `${ORIGIN}/`,
  name: 'Dinner Shelf',
  inLanguage: 'en-US',
  publisher: { '@id': ORGANIZATION['@id'] },
};

const price = (name, amount, duration) => ({
  '@type': 'Offer',
  name,
  price: amount,
  priceCurrency: 'USD',
  ...(duration
    ? { priceSpecification: { '@type': 'UnitPriceSpecification', price: amount, priceCurrency: 'USD', billingDuration: duration } }
    : {}),
});

export const APP = {
  '@type': 'MobileApplication',
  '@id': `${ORIGIN}/#app`,
  name: 'Dinner Shelf',
  description:
    'Recipe saver and AI calorie tracker in one app. Save recipes from TikTok, Instagram, YouTube and any recipe site as clean recipes with calories, plan the week, get a grocery list and log any meal from a photo or a few words.',
  operatingSystem: 'iOS 16.4 or later',
  applicationCategory: 'LifestyleApplication',
  url: `${ORIGIN}/`,
  installUrl: APP_STORE_URL,
  image: OG_IMAGE.url,
  inLanguage: 'en',
  publisher: { '@id': ORGANIZATION['@id'] },
  featureList: [
    'Save recipes from TikTok, Instagram, YouTube and recipe websites',
    'Combine screenshots or scan a cookbook page into one recipe',
    'Estimated calories and macros per serving',
    'Collections and search',
    'Cook mode with timers',
    'Weekly meal planner with a calorie goal',
    'Grocery list built from planned meals',
    'AI food log from a photo or a short description',
  ],
  offers: [
    price('Free, with 10 AI uses a month', 0),
    price('Premium, monthly', 8.99, 'P1M'),
    price('Premium, yearly', 39.99, 'P1Y'),
  ],
};

export const faqPage = (id, qa) => ({
  '@type': 'FAQPage',
  '@id': id,
  mainEntity: qa.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
});

export const breadcrumbs = (id, trail) => ({
  '@type': 'BreadcrumbList',
  '@id': id,
  itemListElement: trail.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: url })),
});

export const jsonLd = (graph) =>
  `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>`;

/** Description, canonical, Open Graph and Twitter tags. */
export function headMeta({ title, description, url, type = 'website' }) {
  const t = esc(title);
  const d = esc(description);
  return `<meta name="description" content="${d}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="Dinner Shelf">
<meta property="og:locale" content="en_US">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${d}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${OG_IMAGE.url}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="${OG_IMAGE.width}">
<meta property="og:image:height" content="${OG_IMAGE.height}">
<meta property="og:image:alt" content="${esc(OG_IMAGE.alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${t}">
<meta name="twitter:description" content="${d}">
<meta name="twitter:image" content="${OG_IMAGE.url}">
<meta name="twitter:image:alt" content="${esc(OG_IMAGE.alt)}">`;
}

export const HEAD_LINKS = `<meta name="theme-color" content="#FFFFFF">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.png" sizes="48x48" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital,opsz,wght@0,6..96,500;1,6..96,500&amp;family=Jost:wght@400;500;600&amp;display=swap" rel="stylesheet">`;
