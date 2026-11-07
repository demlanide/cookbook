// Builds the legal pages (dinnershelf.com/terms, /privacy, …) from the texts in ../legal/.
//
//   node from-design/legal.mjs
//
// Each ../legal/<slug>.html holds one document's body (no <h1>), preceded by two comment lines:
//   <!-- title: Terms of Use -->
//   <!-- updated: November 6, 2026 -->
// The page is written to public/<slug>/index.html, which Caddy serves at /<slug>.
// Unfilled parts of the drafts are wrapped in <mark class="todo">…</mark> so they stand out.
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(web, 'legal');

/** Every legal page, in the order the footer lists them. */
export const LEGAL = [
  ['terms', 'Terms of Use'],
  ['privacy', 'Privacy Policy'],
  ['health-data', 'Consumer Health Data'],
  ['creators', 'Creators & copyright'],
  ['cookies', 'Cookie Policy'],
  ['delete-account', 'Delete your account'],
];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function page(slug, title, updated, body) {
  const nav = LEGAL.map(([s, t]) => `<a href="/${s}"${s === slug ? ' aria-current="page"' : ''}>${esc(t)}</a>`).join('\n      ');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Dinner Shelf</title>
<link rel="canonical" href="https://dinnershelf.com/${slug}">
<meta name="theme-color" content="#FFFFFF">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.png" sizes="48x48" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital,opsz,wght@0,6..96,500;1,6..96,500&amp;family=Jost:wght@400;500;600&amp;display=swap" rel="stylesheet">
<style>
html{-webkit-text-size-adjust:100%}
body{margin:0;background:#FFFFFF;color:#3A3A37;font-family:Jost,system-ui,sans-serif;font-size:16px;line-height:1.65}
a{color:#111111;text-underline-offset:3px}a:hover{color:#9C4126}
:focus-visible{outline:2px solid #9C4126;outline-offset:3px}
.top{max-width:760px;margin:0 auto;padding:20px clamp(16px,5vw,32px);display:flex;align-items:center;justify-content:space-between;gap:16px}
.brand{display:flex;align-items:center;gap:10px;text-decoration:none;font-family:'Bodoni Moda',serif;font-size:20px;color:#111111}
.brand img{width:38px;height:24px}
.home{font-size:14px;color:#666660}
main{max-width:760px;margin:0 auto;padding:24px clamp(16px,5vw,32px) 64px;box-sizing:border-box}
h1{margin:0 0 6px;font-family:'Bodoni Moda',serif;font-weight:500;font-size:clamp(34px,6vw,48px);line-height:1.12;letter-spacing:-0.02em;color:#111111}
.updated{margin:0 0 36px;font-size:14px;color:#666660}
h2{margin:44px 0 10px;font-family:'Bodoni Moda',serif;font-weight:500;font-size:clamp(22px,3.4vw,27px);line-height:1.25;color:#111111}
h3{margin:28px 0 6px;font-size:17px;font-weight:600;color:#111111}
p,ul,ol{margin:0 0 14px}
ul,ol{padding-left:22px}
li{margin:0 0 6px}
strong{color:#111111;font-weight:600}
blockquote{margin:0 0 16px;padding:14px 18px;border-radius:16px;background:#F6F5F1;color:#3A3A37}
.table{overflow-x:auto;margin:0 0 18px}
table{width:100%;border-collapse:collapse;font-size:14px;line-height:1.5}
th,td{text-align:left;vertical-align:top;padding:10px 12px;border-bottom:1px solid #E0E0DC}
th{font-weight:600;color:#111111;background:#F6F5F1}
mark.todo{background:#FCEBD9;color:#9C4126;border-radius:4px;padding:0 3px}
footer{border-top:1px solid #E0E0DC}
.foot{max-width:760px;margin:0 auto;padding:28px clamp(16px,5vw,32px) 40px;display:flex;flex-wrap:wrap;gap:10px 22px;font-size:14px}
.foot a{color:#3A3A37;text-decoration:none}.foot a[aria-current]{color:#111111;font-weight:500}
.foot small{flex-basis:100%;color:#666660;font-size:13px;padding-top:8px}
</style>
</head>
<body>
<header class="top">
  <a class="brand" href="/"><img src="/logo.svg" alt="">Dinner Shelf</a>
  <a class="home" href="/">← Back to dinnershelf.com</a>
</header>
<main>
  <h1>${esc(title)}</h1>
  ${updated ? `<p class="updated">Last updated ${esc(updated)}</p>` : ''}
${body.trim()}
</main>
<footer>
  <nav class="foot" aria-label="Legal">
      ${nav}
      <small>© ${new Date().getFullYear()} Dinner Shelf</small>
  </nav>
</footer>
</body>
</html>
`;
}

const files = readdirSync(src).filter((f) => f.endsWith('.html'));
for (const [slug, fallback] of LEGAL) {
  if (!files.includes(`${slug}.html`)) {
    console.warn(`missing legal/${slug}.html`);
    continue;
  }
  const raw = readFileSync(path.join(src, `${slug}.html`), 'utf8');
  const meta = (k) => raw.match(new RegExp(`<!--\\s*${k}:\\s*(.*?)\\s*-->`))?.[1] ?? null;
  const body = raw.replace(/<!--\s*(title|updated):.*?-->\n?/g, '');
  const out = path.join(web, 'public', slug, 'index.html');
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, page(slug, meta('title') ?? fallback, meta('updated'), body));
  console.log(`public/${slug}/index.html`);
}
