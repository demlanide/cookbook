// The homepage's last pass over the drawn page, used by render.mjs after it draws the canvas. Search
// and screen readers get one h1 and single copies of the sections whose phone and desktop designs
// differ only in a picture; copy that has to be truer than the canvas (Android is in testing) and
// the links to the guide pages go in; images get their sizes. Text that can't be found is reported
// and left as drawn, so a changed canvas still renders.
import path from 'node:path';
import {
  APP,
  GUIDES,
  LEGAL,
  OG_IMAGE,
  ORGANIZATION,
  ORIGIN,
  PLAY,
  PUBLIC,
  WEBSITE,
  esc,
  faqPage,
  jpegSize,
  jsonLd,
  unesc,
} from './site.mjs';

const warn = (what) => console.warn(`landing.mjs: ${what} not found, left as drawn`);
const swap = (html, a, b, what = a.slice(0, 70)) => {
  if (!html.includes(a)) {
    warn(what);
    return html;
  }
  return html.replace(a, () => b);
};

/** The block both() draws for a section: its desktop and phone copies. */
const both = (key) =>
  new RegExp(
    `<div data-section="${key}">\\n<div class="d-only">\\n([\\s\\S]*?)\\n</div>\\n<div class="m-only">\\n([\\s\\S]*?)\\n</div>\\n</div>`,
  );

/** Where the element opening at `start` closes. */
function elementEnd(html, start) {
  const tag = html.slice(start + 1).match(/^\w+/)[0];
  const re = new RegExp(`<${tag}\\b|</${tag}>`, 'g');
  re.lastIndex = start + 1;
  let depth = 1;
  for (let m; (m = re.exec(html)); ) if ((depth += m[0][1] === '/' ? -1 : 1) === 0) return re.lastIndex;
  throw new Error(`unclosed <${tag}>`);
}

/**
 * The first screen keeps its two designs but one heading: the desktop copy holds the h1, with the
 * kicker line folded into it, and on a phone (shell.html, .hero-d) shows only that heading above
 * the phone copy, which loses its own.
 */
function hero(body) {
  const m = body.match(both('hero'));
  if (!m) return warn('hero'), body;
  let [, desk, phone] = m;
  const head = desk.match(/<span style="([^"]*)">([^<]+)<\/span>\s*<h1 style="([^"]*)">/);
  if (!head) return warn('hero heading'), body;
  const gap = [...desk.slice(0, head.index).matchAll(/gap: (\d+px)/g)].pop()?.[1] ?? '26px';
  const kicker = head[2].replace(/^Recipe saver(?! app)/, 'Recipe saver app');
  desk = desk.replace(
    head[0],
    () =>
      `<h1 style="${head[3]}"><span class="kicker" style="display: block; margin-bottom: ${gap}; font-family: Jost, system-ui, sans-serif; line-height: normal; ${head[1]}">${kicker}</span>`,
  );
  const phoneHead = /<span style="[^"]*">[^<]+<\/span>\s*<h1[\s\S]*?<\/h1>\s*/;
  if (!phoneHead.test(phone)) return warn('phone hero heading'), body;
  phone = phone.replace(phoneHead, '');
  return body.replace(
    m[0],
    () => `<div data-section="hero">\n<div class="hero-d">\n${desk}\n</div>\n<div class="m-only hero-m">\n${phone}\n</div>\n</div>`,
  );
}

/** One copy of a section whose designs differ only in the picture starting at `marker`. */
function single(body, key, marker, wrapStyle = '') {
  const m = body.match(both(key));
  if (!m) return warn(key), body;
  const [, desk, phone] = m;
  const di = desk.indexOf(marker);
  const pi = phone.indexOf(marker);
  if (di < 0 || pi < 0) return warn(`${key} picture`), body;
  const de = elementEnd(desk, di);
  const pe = elementEnd(phone, pi);
  const rest = (s, a, b) => s.slice(0, a) + s.slice(b);
  if (rest(desk, di, de).replace(/ id="[\w-]+"/, '') !== rest(phone, pi, pe)) return warn(`${key} with the same copy on phone and desktop`), body;
  const attr = wrapStyle ? ` style="${wrapStyle}"` : '';
  const html = `${desk.slice(0, di)}<div class="d-only"${attr}>${desk.slice(di, de)}</div><div class="m-only"${attr}>${phone.slice(pi, pe)}</div>${desk.slice(de)}`;
  return body.replace(m[0], () => `<div data-section="${key}">\n${html}\n</div>`);
}

/** FAQ answers that go further than the canvas, by the canvas question. */
const FAQ = {
  'What is Dinner Shelf?': {
    a: 'Two apps in one. A recipe saver that turns videos, links and screenshots into clean recipes with calories, and an AI food log that counts anything you eat from a photo or a short description. Both feed the same daily calorie and macro goal. It is on iPhone now, and the Android app is in testing.',
  },
  'Can I import screenshots or cookbook pages?': { q: 'Can I scan my cookbooks and recipe screenshots?' },
  'How does the week planner work?': { q: 'How do the meal planner and grocery list work?' },
  'How does AI food logging work?': {
    q: 'Can I track calories by taking a picture?',
    a: 'Yes. Take a photo of your plate or describe it in your own words, like 2 eggs, toast and a latte. AI recognises each item and estimates the portion. Tap any item to adjust it, then add the meal to your day.',
  },
  'What is included in the free plan?': {
    q: 'Is there a free app to save recipes from TikTok and Instagram?',
    a: 'Yes, Dinner Shelf is free to download. The free plan has everything that doesn’t use AI: unlimited saved recipes, collections, cook mode, the week planner with calorie tracking, grocery lists and Discover. Plus 10 AI uses a month: each recipe import, meal logged from a photo or text, or calorie count for your own recipe uses one. Typing things in yourself never does. Premium makes AI unlimited for $8.99 a month or $39.99 a year.',
  },
  'Is Dinner Shelf on iPhone and Android?': {
    a: 'Dinner Shelf is on the App Store for iPhone now. The Android app is in testing on Google Play: tap the Google Play button to join the testers, and your first month of Premium is free. When it opens to everyone, sign in with the same account and your recipes, collections and meal plans come with you.',
  },
};

function faq(body) {
  const used = new Set();
  body = body.replace(
    /(<details class="faq"[^>]*>\s*<summary[^>]*>\s*<h3[^>]*>)([^<]*)(<\/h3>[\s\S]*?<p(?:\s[^>]*)?>)([^<]*)(<\/p>)/g,
    (all, open, q, mid, a, end) => {
      const o = FAQ[unesc(q)];
      if (!o) return all;
      used.add(unesc(q));
      return open + (o.q ? esc(o.q) : q) + mid + (o.a ? esc(o.a) : a) + end;
    },
  );
  for (const q of Object.keys(FAQ)) if (!used.has(q)) warn(`FAQ "${q}"`);
  return body;
}

/** A link to a guide at the end of the paragraph that holds `text`. */
function guideLink(body, text, slug, label) {
  const at = body.indexOf(text);
  if (at < 0) return warn(text), body;
  const end = body.indexOf('</p>', at);
  const a = ` <a href="/${slug}/" style="font-weight: 500; text-underline-offset: 3px">${esc(label)}</a>`;
  return body.slice(0, end) + a + body.slice(end);
}

function images(body) {
  const fold = body.indexOf('<div data-section="sources">');
  const sizes = {};
  return body
    .replace(/<img src="\/img\/([\w-]+)\.jpg"(?! width)/g, (tag, name, at) => {
      const { width, height } = (sizes[name] ??= jpegSize(path.join(PUBLIC, 'img', `${name}.jpg`)));
      return `${tag} width="${width}" height="${height}"${fold >= 0 && at > fold ? ' loading="lazy" decoding="async"' : ''}`;
    })
    .replace(/<img src="\/logo\.svg"(?! width)/g, '<img src="/logo.svg" width="54" height="34"');
}

export function finish(body) {
  body = hero(body);
  body = single(body, 'widgets', '<div role="img"');
  body = single(body, 'statement', '<div aria-hidden="true" style="width:', 'width: 100%');
  body = faq(body);

  // The canvas says Android is out; it is in testing, and the Google Play buttons open the tester sign-up.
  body = body
    .replaceAll('aria-label="Get it on Google Play"', `aria-label="${PLAY.label}"`)
    .replace(/(<span style="font-size: 11px; opacity: 0\.\d+">)Get it on(<\/span>)/g, `$1${PLAY.small}$2`);
  body = swap(
    body,
    'On iPhone and Android, with your first week of Premium on us.',
    'On iPhone now, with your first week of Premium on us. Android is in testing: join as a tester and your first month is free.',
  );
  body = swap(body, 'Requires iOS 16.4 or Android 7.0 or later', 'Requires iOS 16.4 or later. Android testers need Android 7.0 or later.');
  body = body.replaceAll(
    'Turn TikToks, Reels and links into clean recipes with calories.',
    'Save recipes from TikTok, Instagram Reels, YouTube and any site as clean recipes with calories.',
  );

  for (const [from, to] of [
    ['A bowl of pappardelle with beef ragù', 'Beef ragù pappardelle, a recipe saved from a TikTok video'],
    ['Photo of a breakfast plate with fried eggs, toast and avocado', 'Photo of fried eggs, toast and avocado, ready to log with the photo calorie counter'],
    ['A table with bowls of vegetables, eggs and avocado', 'A table of vegetables, eggs and avocado, a meal to log from a photo'],
    ['Photo of a breakfast plate with eggs and toast', 'Breakfast of eggs and toast, logged from a photo with estimated calories'],
    ['Fresh vegetables and herbs sorted into containers', 'Fresh vegetables and herbs for a grocery list built from recipes'],
    ['Two people cooking together in a bright kitchen', 'Two people cooking together, following a recipe step by step'],
  ])
    body = swap(body, `alt="${esc(from)}"`, `alt="${esc(to)}"`, `alt "${from}"`);

  for (const [text, slug, label] of [
    ['Dinner Shelf writes out the ingredients, steps and calories per serving', 'save-tiktok-instagram-recipes', 'How saving from TikTok and Instagram works'],
    ['You check it once.', 'recipe-calorie-calculator', 'Try the recipe calorie calculator'],
    ['calories add up before you cook anything.', 'grocery-list-from-recipes', 'How the grocery list is built'],
    ['No food database to search, no barcodes, no weighing every gram.', 'ai-calorie-tracker', 'More on the AI calorie tracker'],
    ['smart ones like Under 30 min and Cooked that sort themselves.', 'recipe-organizer-app', 'How to organize your recipes'],
    ['The screen stays on while you cook.', 'cook-mode-app', 'About cook mode'],
    ['scan a printed page, or type a family recipe in.', 'digital-recipe-book-app', 'Your digital recipe book'],
  ])
    body = guideLink(body, text, slug, label);

  // The journal's cards, to the guides that answer them.
  for (const [title, slug] of [
    ['How to save recipes from TikTok', 'save-tiktok-instagram-recipes'],
    ['Weekly meal planning for beginners', 'grocery-list-from-recipes'],
    ['How to count calories in homemade meals', 'recipe-calorie-calculator'],
  ]) {
    const at = body.indexOf(title);
    const open = at < 0 ? -1 : body.lastIndexOf('<a href="#journal"', at);
    if (open < 0) warn(`journal card "${title}"`);
    else body = body.slice(0, open) + `<a href="/${slug}/"` + body.slice(open + '<a href="#journal"'.length);
  }

  const guides = body.match(/(<nav aria-label="Guides"[^>]*>\s*<span[^>]*>[^<]*<\/span>)([\s\S]*?)(\s*<\/nav>)/);
  if (!guides) warn('footer guides');
  else {
    const style = guides[2].match(/<a href="[^"]*"( style="[^"]*")/)?.[1] ?? '';
    const links = GUIDES.map(([slug, label]) => `\n          \n            <a href="/${slug}/"${style}>${esc(label)}</a>`).join('');
    body = body.replace(guides[0], () => `${guides[1]}${links}${guides[3]}`);
  }
  // Caddy serves the legal pages at /<slug>/ and redirects /<slug> there.
  body = body.replace(new RegExp(`href="/(${LEGAL.map(([s]) => s).join('|')})"`, 'g'), 'href="/$1/"');

  return images(body);
}

/** The whole page: the shell around the body, the page script's data and the structured data. */
export function assemble(shell, body, data) {
  const meta = (re) => unesc(shell.match(re)?.[1] ?? '');
  const qa = [...body.matchAll(/<details class="faq"[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>[\s\S]*?<p(?:\s[^>]*)?>([\s\S]*?)<\/p>\s*<\/details>/g)].map(
    (m) => [unesc(m[1]), unesc(m[2])],
  );
  const graph = [
    ORGANIZATION,
    WEBSITE,
    {
      '@type': 'WebPage',
      '@id': `${ORIGIN}/#webpage`,
      url: `${ORIGIN}/`,
      name: meta(/<title>([^<]*)<\/title>/),
      description: meta(/<meta name="description" content="([^"]*)">/),
      isPartOf: { '@id': WEBSITE['@id'] },
      about: { '@id': APP['@id'] },
      primaryImageOfPage: { '@type': 'ImageObject', url: OG_IMAGE.url, width: OG_IMAGE.width, height: OG_IMAGE.height },
      inLanguage: 'en-US',
    },
    APP,
    faqPage(`${ORIGIN}/#faq`, qa),
  ];
  return shell
    .replace('<!--BODY-->', () => body)
    .replace('/*PLAN*/null', () => JSON.stringify(data))
    .replace('<!--JSONLD-->', () => jsonLd(graph));
}
