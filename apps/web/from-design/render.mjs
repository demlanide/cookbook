// Turns the canvas landing (desktop + mobile .dc.html, each holding every section) into one static,
// responsive page. Usage: node render.mjs <desktop.dc.html> <mobile.dc.html> <out.html>
import fs from 'node:fs';

const [deskFile, mobFile, outFile] = process.argv.slice(2);
const desk = fs.readFileSync(deskFile, 'utf8');
const mob = fs.readFileSync(mobFile, 'utf8');

const IMG = {
  a23fbebcebbe0676204ec49528ba7d97: 'salmon',
  '79283ace311fb629ce700f1fe19f7348': 'buddha',
  '4b2e850be7beb7aa912f3e21935fac42': 'penne',
  '4098839244ffabc254d3209a167f861f': 'beef',
  '7595a98c2837665a7e352eb81f2f432d': 'ramen',
  '95e128d0fffdb339aadb0f22d058f616': 'soup',
  '220674248117aa8f2adfcc0371274f53': 'eggs',
  b3cfa9977889122ee121af04cc151d1e: 'pancakes',
  c9cfb11b2d2b14a2d90272a44b55e07f: 'cake',
  c3a4f9c26b4757b875ca295b8d95361b: 'quinoa',
  '5dccfea59bff4a975cf0b7aff72dd69d': 'cooking',
  '00bb7711e616ee5b705028ef599d4840': 'ingredients',
  '46268d15cc87fb6ed14cbeebe8f6129f': 'table',
};

function split(src) {
  const markup = src.slice(src.indexOf('</helmet>') + '</helmet>'.length, src.lastIndexOf('</x-dc>'));
  const code = src.slice(src.indexOf('class Component'), src.lastIndexOf('</script>'));
  return { markup, code };
}

function values(code) {
  class DCLogic {
    constructor(props) {
      this.props = props;
      this.state = {};
    }
    setState() {}
  }
  const Component = new Function('DCLogic', `${code}\nreturn Component;`)(DCLogic);
  const v = new Component({ part: 'all', appStoreUrl: '#download', playStoreUrl: '#download' }).renderVals();
  v.week.forEach((d, i) => (d.idx = i));
  v.modes.forEach((m, i) => (m.id = i === 0 ? 'photo' : 'text'));
  v.faq.forEach((q, i) => (q.openAttr = i === 0 ? 'open' : ''));
  return v;
}

/** Hooks for the page script, in place of the canvas's event handlers. */
function prepare(tpl) {
  const swaps = [
    ['onClick="{{d.pick}}"', 'data-day="{{d.idx}}"'],
    ['onClick="{{m.pick}}"', 'data-mode="{{m.id}}"'],
    ['onClick="{{b.pick}}"', 'data-bill-pick="{{b.id}}"'],
    ['onClick="{{toggleLog}}"', 'data-log'],
    ['onClick="{{openMenu}}"', 'data-menu-open'],
    ['onClick="{{closeMenu}}"', 'data-menu-close'],
    ['<span style="{{s.style}}">{{s.label}}</span>', '<span class="rot-item" style="{{s.style}}">{{s.label}}</span>'],
    ['<sc-for list="{{dayMeals}}"', '<div data-day-meals><sc-for list="{{dayMeals}}"'],
    [
      '<span style="color: #666660">{{dayLabel}}</span><span style="font-weight: 600">{{dayTotal}}</span>',
      '<span style="color: #666660" data-day-label>{{dayLabel}}</span><span style="font-weight: 600" data-day-total>{{dayTotal}}</span>',
    ],
    ['width: {{dayPct}}; background: #111111"></span>', 'width: {{dayPct}}; background: #111111" data-day-pct></span>'],
    ['<sc-if value="{{isPhoto}}" hint-placeholder-val="{{ true }}">', '<sc-if value="{{true}}">'],
    ['<sc-if value="{{isText}}" hint-placeholder-val="{{ false }}">', '<sc-if value="{{true}}">'],
    [
      '<div style="position: relative; height: 150px;',
      '<div data-mode-panel="photo" style="position: relative; height: 150px;',
    ],
    ['<div style="min-height: 150px;', '<div data-mode-panel="text" hidden style="min-height: 150px;'],
    ['<sc-if value="{{menuOpen}}" hint-placeholder-val="{{ false }}">', '<sc-if value="{{true}}">'],
    [
      '<div role="dialog" aria-label="Menu" style="position: absolute; left: 0; right: 0; top: 0; z-index: 20; min-height: 844px;',
      '<div role="dialog" aria-modal="true" aria-label="Menu" data-menu hidden style="position: fixed; inset: 0; z-index: 20; overflow-y: auto;',
    ],
    ['<section id="top" ', '<section '],
  ];
  for (const [a, b] of swaps) tpl = tpl.split(a).join(b);
  // The meal rows' closing: end the data-day-meals wrapper right after the loop.
  tpl = tpl.replace(/(<div data-day-meals><sc-for list="\{\{dayMeals\}\}"[\s\S]*?<\/sc-for>)/, '$1</div>');
  // FAQ: native disclosure, so it works without script.
  tpl = tpl.replace(
    /<sc-for list="\{\{faq\}\}"[\s\S]*?<\/sc-for>/,
    `<sc-for list="{{faq}}" as="q">
        <details class="faq" {{q.openAttr}} style="border-bottom: 1px solid #E0E0DC">
          <summary style="padding: 20px 0; font-size: clamp(17px, 1.8vw, 19px); font-weight: 500; color: #111111; display: flex; justify-content: space-between; align-items: center; gap: 16px; cursor: pointer">
            <h3 style="margin: 0; font: inherit">{{q.q}}</h3>
            <span aria-hidden="true" class="faq-icon" style="flex: 0 0 36px; height: 36px; box-sizing: border-box; border-radius: 18px; border: 1px solid #E0E0DC; display: flex; align-items: center; justify-content: center; transition: transform 0.2s"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"></path></svg></span>
          </summary>
          <p style="margin: 0; padding: 0 52px 22px 0; font-size: 16px; line-height: 1.65; color: #3A3A37">{{q.a}}</p>
        </details>
      </sc-for>`,
  );
  return tpl;
}

const esc = (s) =>
  s
    .replace(/&(?!#?\w+;)/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function lookup(path, scope) {
  path = path.trim();
  if (path === 'true') return true;
  if (path === 'false') return false;
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), scope);
}

function subst(s, scope) {
  return s
    .replace(/\s+on[A-Z]\w*="\{\{[^}]*\}\}"/g, '')
    .replace(/\s*hint-placeholder-[\w-]+="[^"]*"/g, '')
    .replace(/\{\{(.*?)\}\}/g, (_, p) => {
      const v = lookup(p, scope);
      if (v === undefined) throw new Error(`no value for {{${p}}}`);
      return v === null ? '' : esc(String(v));
    });
}

function render(tpl, scope) {
  let out = '';
  let i = 0;
  const open = /<sc-(for|if)\b([^>]*)>/g;
  for (;;) {
    open.lastIndex = i;
    const m = open.exec(tpl);
    if (!m) return out + subst(tpl.slice(i), scope);
    out += subst(tpl.slice(i, m.index), scope);
    const tag = m[1];
    const any = new RegExp(`<sc-${tag}\\b[^>]*>|</sc-${tag}>`, 'g');
    any.lastIndex = open.lastIndex;
    let depth = 1;
    let mm;
    while (depth > 0) {
      mm = any.exec(tpl);
      if (!mm) throw new Error(`unclosed sc-${tag}`);
      depth += mm[0].startsWith('</') ? -1 : 1;
    }
    const inner = tpl.slice(open.lastIndex, mm.index);
    i = any.lastIndex;
    if (tag === 'if') {
      if (lookup(m[2].match(/value="\{\{(.*?)\}\}"/)[1], scope)) out += render(inner, scope);
    } else {
      const list = lookup(m[2].match(/list="\{\{(.*?)\}\}"/)[1], scope);
      const as = m[2].match(/as="(\w+)"/)[1];
      for (const item of list) out += render(inner, { ...scope, [as]: item });
    }
  }
}

/** The top-level `show.X` blocks of a landing, by key. */
function sections(markup) {
  const out = {};
  const re = /<sc-if value="\{\{show\.(\w+)\}\}"[^>]*>/g;
  let m;
  while ((m = re.exec(markup))) {
    let depth = 1;
    const any = /<sc-if\b[^>]*>|<\/sc-if>/g;
    any.lastIndex = re.lastIndex;
    let mm;
    while (depth > 0) {
      mm = any.exec(markup);
      depth += mm[0].startsWith('</') ? -1 : 1;
    }
    out[m[1]] = markup.slice(re.lastIndex, mm.index).trim();
    re.lastIndex = any.lastIndex;
  }
  return out;
}

const D = split(desk);
const M = split(mob);
const dv = values(D.code);
const mv = values(M.code);
const ds = sections(prepare(D.markup));
const ms = sections(prepare(M.markup));

// Analytics (admin A1): each block is a `data-section` for scroll depth, and every store button
// goes through /go/<store>?p=<placement> so the server counts the click before redirecting.
// Buttons that only scroll to #download carry their placement in data-p.
const SECTION = {
  hero: 'hero',
  rot: 'sources',
  two: 'two_in_one',
  how: 'how',
  plan: 'plan',
  track: 'track',
  feat: 'features',
  wid: 'widgets',
  stmt: 'statement',
  price: 'pricing',
  journal: 'journal',
  faq: 'faq',
  cta: 'cta',
  foot: 'footer',
};
const PLACEMENT = { hdr: 'header', hero: 'hero', stmt: 'statement', price: 'pricing', cta: 'cta', foot: 'footer' };
const scope = (vals, key) => {
  // On the phone the header's store buttons sit in the menu.
  const p = key === 'hdr' ? 'menu' : (PLACEMENT[key] ?? key);
  return { ...vals, appStoreUrl: `/go/ios?p=${p}`, playStoreUrl: `/go/android?p=${p}` };
};
const draw = (key, mobile) => {
  const html = mobile ? render(ms[key], scope(mv, key)) : render(ds[key], scope(dv, key));
  return html.replaceAll('href="#download"', `href="#download" data-p="${PLACEMENT[key] ?? key}"`);
};
const tag = (key, html) => (SECTION[key] ? `<div data-section="${SECTION[key]}">\n${html}\n</div>` : html);
const both = (key) =>
  tag(key, `<div class="d-only">\n${draw(key, false)}\n</div>\n<div class="m-only">\n${draw(key, true)}\n</div>`);
const one = (key) => tag(key, draw(key, false));

let body = [
  both('hdr'),
  `<main>`,
  both('hero'),
  one('rot'),
  one('two'),
  one('how'),
  one('plan'),
  one('track'),
  one('feat'),
  ...(ds.wid ? [ms.wid ? both('wid') : one('wid')] : []),
  both('stmt'),
  one('price'),
  one('journal'),
  one('faq'),
  one('cta')
    .replace(
      '<div style="display: flex; flex-wrap: wrap; gap: 12px; align-items: center">',
      '<div class="cta-stores" style="display: flex; flex-wrap: wrap; gap: 12px; align-items: center">',
    )
    .replace('iOS [MIN VERSION] or Android [MIN VERSION]', 'iOS 16.4 or Android 7.0'),
  `</main>`,
  one('foot')
    .replace(
      '<div style="display: flex; flex-wrap: wrap; gap: 40px 48px">',
      '<div class="foot-cols" style="display: flex; flex-wrap: wrap; gap: 40px 48px">',
    )
    .replaceAll(
      'style="flex: 1 1 160px; display: flex; flex-direction: column; gap: 12px"',
      'class="foot-col" style="flex: 1 1 160px; display: flex; flex-direction: column; gap: 12px"',
    ),
].join('\n\n');

// The logo (an SVG on the canvas) is served from the site root.
const LOGO = { '5b2296ad162a522ca2b86ca6a097dd1a': '/logo.svg', fbe611c008cde7a56c4fe351aeb07010: '/icon.svg' };
// Sections drawn twice (desktop and phone) keep their anchor id on the first copy only.
for (const id of ['widgets']) {
  const first = body.indexOf(`id="${id}"`);
  if (first >= 0) body = body.slice(0, first + 1) + body.slice(first + 1).replaceAll(` id="${id}"`, '');
}
for (const [id, path] of Object.entries(LOGO)) body = body.replaceAll(`/_blob/${id}`, path);
for (const [id, name] of Object.entries(IMG)) body = body.replaceAll(`/_blob/${id}`, `/img/${name}.jpg`);
if (body.includes('/_blob/')) throw new Error('an image was not mapped');
if (/\{\{|<sc-/.test(body)) throw new Error('template left over');

// What the page script needs to redraw the planner and the log card: the design's own values
// for each day and for both states of the log button.
const Desk = new Function('DCLogic', `${D.code}\nreturn Component;`)(
  class {
    constructor(p) {
      this.props = p;
    }
    setState() {}
  },
);
const at = (state) => {
  const c = new Desk({ part: 'all' });
  c.state = { ...c.state, ...state };
  return c.renderVals();
};
const planData = dv.week.map((_, day) => {
  const v = at({ day });
  return {
    meals: v.dayMeals.map((m) => ({ ...m, img: m.img.replace(/\/_blob\/(\w+)/, (_, id) => `/img/${IMG[id]}.jpg`) })),
    label: v.dayLabel,
    total: v.dayTotal,
    pct: v.dayPct,
  };
});
const styles = {
  dayOn: dv.week[3].style,
  dayOff: dv.week[0].style,
  modeOn: dv.modes[0].style,
  modeOff: dv.modes[1].style,
};
const logStyles = {
  off: { style: at({ logged: false }).logStyle, label: at({ logged: false }).logLabel },
  on: { style: at({ logged: true }).logStyle, label: at({ logged: true }).logLabel },
};

// Pricing: both billing choices, so the page script can switch the Premium card.
const billData = {
  year: at({ bill: 'year' }).bill,
  month: at({ bill: 'month' }).bill,
  on: at({ bill: 'year' }).bills[0].style,
  off: at({ bill: 'year' }).bills[1].style,
};

const faqJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: dv.faq.map((q) => ({ '@type': 'Question', name: q.q, acceptedAnswer: { '@type': 'Answer', text: q.a } })),
};

const page = fs
  .readFileSync(new URL('./shell.html', import.meta.url), 'utf8')
  .replace('<!--BODY-->', body)
  .replace('/*PLAN*/null', JSON.stringify({ plan: planData, styles, log: logStyles, bill: billData }))
  .replace('<!--FAQ-JSONLD-->', `<script type="application/ld+json">${JSON.stringify(faqJsonLd)}</script>`);
fs.writeFileSync(outFile, page);
console.log(`wrote ${outFile}: ${(page.length / 1024).toFixed(0)} KB`);
