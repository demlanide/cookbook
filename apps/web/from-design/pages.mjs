// Builds the guide pages (public/<slug>/index.html), the 404 page, sitemap.xml, robots.txt and
// llms.txt. The header, footer, storage notice, visit analytics and Android tester dialog come from
// the homepage, so run this after render.mjs and legal.mjs. Run: node from-design/pages.mjs

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BLURB, GUIDE_PAGES, UPDATED } from './guides.mjs';
import { INGREDIENTS } from './ingredients.mjs';
import {
  APP,
  APP_STORE_URL,
  GUIDES,
  HEAD_LINKS,
  LEGAL,
  ORGANIZATION,
  ORIGIN,
  PUBLIC,
  SUPPORT,
  WEBSITE,
  breadcrumbs,
  esc,
  faqPage,
  headMeta,
  jpegSize,
  jsonLd,
  shellParts,
  storeButtons,
} from './site.mjs';

const shell = shellParts();
const home = readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
const LABEL = Object.fromEntries(GUIDES);
const COUNT = INGREDIENTS.length;

/** The homepage footer, with its in-page links pointed back at the homepage. */
function footer(current) {
  const m = home.match(/<footer id="footer"[\s\S]*?<\/footer>/);
  if (!m) throw new Error('index.html: footer not found');
  return m[0]
    .replace(/href="#(?!cookie-settings")([a-z-]+)"/g, 'href="/#$1"')
    .replace(/\?p=footer"/g, '?p=guide_footer"')
    .replace(`href="/${current}/"`, `href="/${current}/" aria-current="page"`);
}

const CSS = `
html{-webkit-text-size-adjust:100%}
body{margin:0;background:#FFFFFF;color:#111111;font-family:Jost,system-ui,sans-serif;font-size:17px;line-height:1.65}
a{color:#111111;text-underline-offset:3px}a:hover{color:#9C4126}
:focus-visible{outline:2px solid #9C4126;outline-offset:3px}
img{max-width:100%;height:auto}
.vh{position:absolute!important;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.wrap{max-width:1200px;margin:0 auto;padding:0 clamp(20px,5vw,48px);box-sizing:border-box}
.top{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-top:22px;padding-bottom:22px}
.brand{display:flex;align-items:center;gap:10px;text-decoration:none;color:#111111}
.brand img{width:54px;height:34px;display:block}
.brand span{font-family:'Bodoni Moda',serif;font-size:25px}
.brand i{font-style:italic}
.nav{display:flex;align-items:center;gap:clamp(14px,2.6vw,30px);font-size:15px;font-weight:500}
.nav a{text-decoration:none}
.nav .cta{height:44px;padding:0 20px;border-radius:22px;background:#111111;color:#FFFFFF;display:flex;align-items:center}
.nav .cta:hover{background:#2B2B29;color:#FFFFFF}
.crumbs ol{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:8px;font-size:14px;color:#666660}
.crumbs li+li::before{content:"/";margin-right:8px;color:#C9C9C4}
.crumbs a{color:#666660}
.hero{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:clamp(32px,5vw,72px);align-items:center;padding:clamp(24px,4vw,48px) 0 clamp(40px,6vw,80px)}
.hero.solo{grid-template-columns:minmax(0,1fr);max-width:820px;padding-bottom:clamp(28px,4vw,44px)}
.kicker{margin:0 0 22px;font-size:13px;font-weight:500;letter-spacing:.18em;text-transform:uppercase;color:#3A3A37}
h1{font-family:'Bodoni Moda',serif;font-weight:500;font-size:clamp(38px,5.4vw,66px);line-height:1.03;letter-spacing:-.025em;margin:0;text-wrap:balance}
.lede{margin:24px 0 0;max-width:580px;font-size:19px;line-height:1.6;color:#3A3A37}
.stores{display:flex;flex-wrap:wrap;gap:10px;margin-top:30px}
.store{height:52px;padding:0 18px 0 14px;box-sizing:border-box;border-radius:14px;background:#111111;color:#FFFFFF;text-decoration:none;display:inline-flex;align-items:center;gap:10px}
.store:hover{color:#FFFFFF;background:#2B2B29}
.store>span{display:flex;flex-direction:column;line-height:1.1}
.store small{font-size:11px;opacity:.75}
.store b{font-size:16px;font-weight:600}
.hero figure{margin:0}
.hero img{display:block;width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:28px}
.prose{max-width:720px;margin:0 auto}
.prose h2{font-family:'Bodoni Moda',serif;font-weight:500;font-size:clamp(28px,3.4vw,40px);line-height:1.1;letter-spacing:-.015em;margin:clamp(44px,6vw,64px) 0 16px;text-wrap:balance}
.prose p{margin:0 0 16px;color:#3A3A37}
.prose ul,.prose ol{margin:0 0 16px;padding-left:22px;color:#3A3A37}
.prose li{margin-bottom:10px;padding-left:4px}
.prose li::marker{color:#9C4126}
.prose b{color:#111111;font-weight:600}
.prose figure{margin:8px 0 24px}
.prose figure img{display:block;width:100%;aspect-ratio:3/2;object-fit:cover;border-radius:24px}
.qa-list{border-top:1px solid #E0E0DC}
details.qa{border-bottom:1px solid #E0E0DC}
details.qa summary{list-style:none;cursor:pointer;padding:20px 44px 20px 0;position:relative}
details.qa summary::-webkit-details-marker{display:none}
details.qa h3{margin:0;font-size:18px;font-weight:500;line-height:1.4;color:#111111}
details.qa summary::after{content:"+";position:absolute;right:6px;top:14px;font-size:28px;font-weight:300;line-height:1.2;color:#9C4126}
details.qa[open] summary::after{content:"\\2212"}
details.qa p{margin:0 0 22px}
.related{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px}
.related a{display:block;padding:22px;border:1px solid #E0E0DC;border-radius:20px;text-decoration:none;color:#111111}
.related a:hover{border-color:#111111;color:#111111}
.related b{display:block;font-family:'Bodoni Moda',serif;font-weight:500;font-size:22px;line-height:1.15;margin-bottom:8px}
.related span{font-size:15px;line-height:1.5;color:#3A3A37}
.home-link{margin-top:18px!important;font-size:15px}
.band{margin:clamp(56px,8vw,96px) 0 0;padding:clamp(44px,6vw,72px) clamp(24px,5vw,64px);border-radius:32px;background:#111111;color:#FFFFFF;text-align:center}
.band h2{margin:0;font-family:'Bodoni Moda',serif;font-weight:500;font-size:clamp(34px,4.6vw,56px);line-height:1.04;letter-spacing:-.02em;text-wrap:balance}
.band p{max-width:560px;margin:16px auto 0;color:rgba(255,255,255,.78)}
.band .stores{justify-content:center}
.band .store{background:#FFFFFF;color:#111111}
.band .store:hover{background:#EDEDEA;color:#111111}
.band .req{display:block;margin-top:18px;font-size:13px;color:rgba(255,255,255,.6)}
.wake{display:flex;flex-wrap:wrap;align-items:center;gap:12px 16px;margin:8px 0 16px;padding:18px 20px;border:1px solid #E0E0DC;border-radius:18px}
.wake button{height:44px;padding:0 20px;border:0;border-radius:22px;background:#111111;color:#FFFFFF;font:inherit;font-size:15px;font-weight:500;cursor:pointer}
.wake button[aria-pressed="true"]{background:#9C4126}
.wake p{margin:0!important;font-size:15px}
@media (max-width:800px){.nav a:not(.cta){display:none}.hero{grid-template-columns:minmax(0,1fr)}.hero img{aspect-ratio:3/2}}
@media (max-width:640px){.foot-cols{gap:32px 20px !important}.foot-col{flex-basis:140px !important}.brand span{font-size:22px}.brand img{width:44px;height:28px}.nav .cta{height:40px;padding:0 16px}}
`;

const CALC_CSS = `
.calc{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:clamp(24px,4vw,48px);align-items:start;margin-bottom:clamp(24px,4vw,40px);padding:clamp(20px,3vw,32px);border:1px solid #E0E0DC;border-radius:28px}
.calc h2{grid-column:1/-1;margin:0;font-family:'Bodoni Moda',serif;font-weight:500;font-size:clamp(26px,3vw,34px);line-height:1.1}
.calc label,.calc .lbl{font-size:14px;font-weight:500;color:#111111}
.calc input,.calc select,.calc textarea{box-sizing:border-box;width:100%;min-height:46px;padding:10px 12px;border:1px solid #C9C9C4;border-radius:12px;background:#FFFFFF;color:#111111;font:inherit;font-size:16px}
.calc input:focus,.calc select:focus,.calc textarea:focus{outline:2px solid #9C4126;outline-offset:1px;border-color:#9C4126}
.calc [aria-invalid="true"]{border-color:#B3261E}
.cols,.row{display:grid;grid-template-columns:minmax(0,1fr) 92px 150px 44px;gap:8px;align-items:center}
.cols{margin:4px 0 6px;font-size:13px;color:#666660}
.rows{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.row output{grid-column:1/-1;margin-top:-2px;font-size:13px;color:#666660}
.row output.bad{color:#B3261E}
.rm{width:44px;height:44px;border:1px solid #E0E0DC;border-radius:12px;background:#FFFFFF;color:#3A3A37;font:inherit;font-size:20px;line-height:1;cursor:pointer}
.rm:hover{border-color:#111111}
.calc-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}
.btn{min-height:44px;padding:0 18px;border:1px solid #111111;border-radius:22px;background:#FFFFFF;color:#111111;font:inherit;font-size:15px;font-weight:500;cursor:pointer}
.btn.dark{background:#111111;color:#FFFFFF}
.btn:hover{background:#F4F4F1}.btn.dark:hover{background:#2B2B29}
.paste{margin-top:22px}
.paste summary{cursor:pointer;font-weight:500}
.paste textarea{min-height:140px;margin:10px 0}
.paste-note{margin:10px 0 0;font-size:14px;color:#3A3A37}
.res{position:sticky;top:20px;display:grid;gap:16px}
.serv{display:grid;gap:6px;max-width:160px}
.res table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
.res caption{text-align:left;font-size:14px;color:#666660;padding-bottom:8px}
.res th,.res td{padding:10px 0;border-bottom:1px solid #E0E0DC;text-align:right;font-size:16px}
.res th:first-child{text-align:left;font-weight:400;color:#3A3A37}
.res thead th{font-size:13px;font-weight:500;color:#666660}
.res tr.kcal td{font-family:'Bodoni Moda',serif;font-size:26px}
.res .live{margin:0;font-size:14px;color:#3A3A37}
.res .src{margin:0;font-size:13px;color:#666660}
@media (max-width:800px){.calc{grid-template-columns:minmax(0,1fr)}.res{position:static}.cols{display:none}.row{grid-template-columns:minmax(0,1fr) minmax(0,1fr) 44px}.row .food{grid-column:1/-1}}
`;

function calculator() {
  const foods = INGREDIENTS.map(([name, kcal, p, c, f, units]) => {
    const [label, extra = ''] = name.split('|');
    return [label, extra, kcal, p, c, f, units];
  });
  return `<section class="calc" id="calculator" data-section="calculator_tool" aria-labelledby="calc-title">
  <h2 id="calc-title">Calculate calories and macros for a recipe</h2>
  <form id="calc" novalidate>
    <div class="cols" aria-hidden="true"><span>Ingredient</span><span>Amount</span><span>Unit</span><span></span></div>
    <ol class="rows" data-rows></ol>
    <div class="calc-actions">
      <button type="button" class="btn dark" data-add>Add ingredient</button>
      <button type="button" class="btn" data-example>Try an example</button>
      <button type="button" class="btn" data-clear>Clear</button>
    </div>
    <details class="paste">
      <summary>Paste an ingredient list instead</summary>
      <label for="paste" class="vh">Ingredient list, one per line</label>
      <textarea id="paste" placeholder="2 cups cooked white rice&#10;200 g chicken breast&#10;1 tbsp olive oil"></textarea>
      <button type="button" class="btn dark" data-read>Read the list</button>
      <p class="paste-note" data-paste-note role="status"></p>
    </details>
    <datalist id="foods">${foods.map(([label]) => `<option value="${esc(label)}"></option>`).join('')}</datalist>
    <noscript><p>The calculator needs JavaScript. The method below works by hand.</p></noscript>
  </form>
  <div class="res">
    <div class="serv"><label for="servings">Servings</label><input id="servings" type="number" inputmode="numeric" min="1" step="1" value="2" form="calc"></div>
    <table>
      <caption>Estimated nutrition</caption>
      <thead><tr><th scope="col"><span class="vh">Nutrient</span></th><th scope="col">Whole recipe</th><th scope="col">Per serving</th></tr></thead>
      <tbody>
        <tr class="kcal"><th scope="row">Calories</th><td data-out="kcal_t">0</td><td data-out="kcal_s">0</td></tr>
        <tr><th scope="row">Protein</th><td data-out="p_t">0 g</td><td data-out="p_s">0 g</td></tr>
        <tr><th scope="row">Carbs</th><td data-out="c_t">0 g</td><td data-out="c_s">0 g</td></tr>
        <tr><th scope="row">Fat</th><td data-out="f_t">0 g</td><td data-out="f_s">0 g</td></tr>
      </tbody>
    </table>
    <p class="live" data-live aria-live="polite"></p>
    <p class="src">Estimates from USDA FoodData Central figures for generic ingredients. Not medical advice.</p>
  </div>
  <template id="calc-row"><li class="row">
    <input class="food" list="foods" autocomplete="off" placeholder="Start typing, like olive oil">
    <input class="amt" type="number" inputmode="decimal" min="0" step="any" placeholder="0">
    <select class="unit"></select>
    <button type="button" class="rm">&times;</button>
    <output></output>
  </li></template>
</section>
<script>
(() => {
  const FOODS = ${JSON.stringify(foods)};
  const form = document.getElementById('calc');
  if (!form) return;
  const rows = form.querySelector('[data-rows]');
  const tpl = document.getElementById('calc-row');
  const servingsEl = document.getElementById('servings');
  const live = document.querySelector('[data-live]');
  const note = form.querySelector('[data-paste-note]');
  const out = {};
  for (const el of document.querySelectorAll('[data-out]')) out[el.dataset.out] = el;
  const VOL = { cup: 236.588, tbsp: 14.787, tsp: 4.929, ml: 1, l: 1000, 'fl oz': 29.574 };
  const MASS = { g: 1, oz: 28.3495, lb: 453.592, kg: 1000 };
  const STOP = new Set(['or', 'and', 'with', 'of', 'the', 'a', 'to', 'in', 'for', 'on']);
  const sing = (w) => w.replace(/ies$/, 'y').replace(/(oes|ches|shes|sses|xes)$/, (m) => m.slice(0, -2)).replace(/s$/, '');
  const words = (s) =>
    (s.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/\\(.*?\\)/g, ' ').match(/[a-z0-9%]+/g) || [])
      .filter((w) => !STOP.has(w))
      .map(sing);
  const foods = FOODS.map(([label, extra, kcal, p, c, f, u]) => {
    const cut = label.indexOf(',');
    const main = words(cut < 0 ? label : label.slice(0, cut));
    return {
      label, kcal, p, c, f, u,
      main: main.filter((w) => /^[a-z]/.test(w)),
      qual: words(cut < 0 ? '' : label.slice(cut + 1)).concat(main.filter((w) => !/^[a-z]/.test(w))),
      alias: words(extra),
    };
  });
  const byLabel = new Map(foods.map((f) => [f.label.toLowerCase(), f]));
  const isVol = (k) => k in VOL || k.startsWith('cup,');
  const unitsOf = (food) => {
    const u = food.u;
    const gml = u.ml || (u.cup ? u.cup / VOL.cup : u.tbsp ? u.tbsp / VOL.tbsp : u.tsp ? u.tsp / VOL.tsp : 0);
    const list = Object.entries(u).filter(([k]) => k !== 'ml');
    if (gml) for (const [k, ml] of Object.entries(VOL)) if (k === 'ml' || !(k in u)) list.push([k, ml * gml]);
    return list.concat(Object.entries(MASS));
  };
  const best = (text) => {
    const t = new Set(words(text));
    let top = null;
    let score = 0;
    for (const f of foods) {
      const hit = f.main.filter((w) => t.has(w)).length;
      const all = hit === f.main.length;
      const a = f.alias.filter((w) => t.has(w)).length;
      const q = f.qual.filter((w) => t.has(w)).length;
      const sub = t.size > 0 && [...t].every((w) => f.main.includes(w));
      const s = all ? 10 + 2 * hit + q + a : Math.max(2 * hit + 5 * a, sub ? 8 + hit : 0);
      if (s > score) { top = f; score = s; }
    }
    return score >= 5 ? top : null;
  };
  const fmt = (n, d) => (Math.round(n * 10 ** d) / 10 ** d).toLocaleString('en-US', { maximumFractionDigits: d });

  const label = () => rows.querySelectorAll('.row').forEach((row, i) => {
    const n = i + 1;
    row.querySelector('.food').setAttribute('aria-label', 'Ingredient ' + n);
    row.querySelector('.amt').setAttribute('aria-label', 'Amount of ingredient ' + n);
    row.querySelector('.unit').setAttribute('aria-label', 'Unit for ingredient ' + n);
    row.querySelector('.rm').setAttribute('aria-label', 'Remove ingredient ' + n);
  });
  const setFood = (row, food, unit) => {
    row.food = food;
    const sel = row.querySelector('.unit');
    const keep = unit || sel.value;
    sel.replaceChildren(...(food ? unitsOf(food) : Object.entries(MASS)).map(([k, g]) => {
      const o = document.createElement('option');
      o.value = k;
      o.textContent = k;
      o.dataset.g = g;
      return o;
    }));
    if (keep && [...sel.options].some((o) => o.value === keep)) sel.value = keep;
  };
  const addRow = (food, amount, unit) => {
    const row = tpl.content.firstElementChild.cloneNode(true);
    rows.append(row);
    const input = row.querySelector('.food');
    if (food) input.value = food.label;
    if (amount != null) row.querySelector('.amt').value = amount;
    setFood(row, food || null, unit);
    label();
    return row;
  };

  let timer;
  const update = () => {
    const sum = { kcal: 0, p: 0, c: 0, f: 0 };
    let n = 0;
    for (const row of rows.querySelectorAll('.row')) {
      const input = row.querySelector('.food');
      const o = row.querySelector('output');
      const amt = parseFloat(row.querySelector('.amt').value);
      const sel = row.querySelector('.unit');
      const text = input.value.trim();
      const bad = text && !row.food;
      input.setAttribute('aria-invalid', bad ? 'true' : 'false');
      o.classList.toggle('bad', !!bad);
      if (bad) { o.textContent = 'Pick an ingredient from the list.'; continue; }
      if (!row.food || !(amt > 0)) { o.textContent = ''; continue; }
      const g = amt * parseFloat(sel.selectedOptions[0]?.dataset.g || 0);
      const f = row.food;
      sum.kcal += (f.kcal * g) / 100;
      sum.p += (f.p * g) / 100;
      sum.c += (f.c * g) / 100;
      sum.f += (f.f * g) / 100;
      n++;
      o.textContent = fmt(g, 0) + ' g · ' + fmt((f.kcal * g) / 100, 0) + ' kcal';
    }
    const s = Math.max(1, Math.round(parseFloat(servingsEl.value) || 1));
    out.kcal_t.textContent = fmt(sum.kcal, 0);
    out.kcal_s.textContent = fmt(sum.kcal / s, 0);
    for (const k of ['p', 'c', 'f']) {
      out[k + '_t'].textContent = fmt(sum[k], 1) + ' g';
      out[k + '_s'].textContent = fmt(sum[k] / s, 1) + ' g';
    }
    clearTimeout(timer);
    timer = setTimeout(() => {
      live.textContent = n
        ? n + (n === 1 ? ' ingredient: ' : ' ingredients: ') + fmt(sum.kcal, 0) + ' kcal in total, ' + fmt(sum.kcal / s, 0) + ' kcal per serving.'
        : '';
    }, 600);
  };

  rows.addEventListener('input', (e) => {
    const row = e.target.closest('.row');
    if (e.target.classList.contains('food')) {
      const f = byLabel.get(e.target.value.trim().toLowerCase());
      if (f !== row.food) setFood(row, f || null, f && Object.keys(f.u).find((k) => k !== 'ml'));
    }
    update();
  });
  rows.addEventListener('change', (e) => {
    const row = e.target.closest('.row');
    if (e.target.classList.contains('food') && !row.food && e.target.value.trim()) {
      const f = best(e.target.value);
      if (f) { e.target.value = f.label; setFood(row, f, Object.keys(f.u).find((k) => k !== 'ml')); }
    }
    update();
  });
  rows.addEventListener('click', (e) => {
    if (!e.target.classList.contains('rm')) return;
    const row = e.target.closest('.row');
    const next = row.nextElementSibling || row.previousElementSibling;
    row.remove();
    if (!rows.children.length) addRow();
    label();
    update();
    (next || rows.firstElementChild).querySelector('.food').focus();
  });
  servingsEl.addEventListener('input', update);
  form.addEventListener('submit', (e) => e.preventDefault());
  form.querySelector('[data-add]').addEventListener('click', () => addRow().querySelector('.food').focus());
  form.querySelector('[data-clear]').addEventListener('click', () => {
    rows.replaceChildren();
    addRow();
    addRow();
    note.textContent = '';
    update();
  });
  const pick = (label) => byLabel.get(label.toLowerCase());
  form.querySelector('[data-example]').addEventListener('click', () => {
    rows.replaceChildren();
    addRow(pick('Chicken breast, raw'), 400, 'g');
    addRow(pick('White rice, uncooked'), 1, 'cup');
    addRow(pick('Broccoli'), 2, 'cup, chopped');
    addRow(pick('Olive oil'), 2, 'tbsp');
    addRow(pick('Soy sauce'), 2, 'tbsp');
    addRow(pick('Garlic'), 3, 'clove');
    servingsEl.value = 4;
    update();
  });

  const FRAC = { '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75, '⅛': 0.125 };
  const UNIT = [
    [/^(fl\\.? ?oz|fluid ounces?)\\b\\.?/, 'fl oz'], [/^(grams?|g)\\b\\.?/, 'g'], [/^(kilograms?|kgs?)\\b\\.?/, 'kg'],
    [/^(ounces?|oz)\\b\\.?/, 'oz'], [/^(pounds?|lbs?)\\b\\.?/, 'lb'], [/^(millilit(?:er|re)s?|ml)\\b\\.?/, 'ml'],
    [/^(lit(?:er|re)s?|l)\\b\\.?/, 'l'], [/^(cups?|c)\\b\\.?/, 'cup'], [/^(tablespoons?|tbsps?|tbs)\\b\\.?/, 'tbsp'],
    [/^(teaspoons?|tsps?)\\b\\.?/, 'tsp'],
  ];
  const parse = (line) => {
    let s = line.replace(/[½⅓⅔¼¾⅛]/g, (m) => ' ' + FRAC[m] + ' ').replace(/^[\\s•*·-]+/, '').toLowerCase().replace(/\\s+/g, ' ').trim();
    let qty = null;
    let m;
    if ((m = s.match(/^(\\d+(?:\\.\\d+)?) (0?\\.\\d+)/))) qty = +m[1] + +m[2];
    else if ((m = s.match(/^(\\d+) (\\d+)\\/(\\d+)/))) qty = +m[1] + m[2] / m[3];
    else if ((m = s.match(/^(\\d+)\\/(\\d+)/))) qty = m[1] / m[2];
    else if ((m = s.match(/^(\\d+(?:\\.\\d+)?) ?(?:-|–|to) ?(\\d+(?:\\.\\d+)?)/))) qty = (+m[1] + +m[2]) / 2;
    else if ((m = s.match(/^(0?\\.\\d+|\\d+(?:\\.\\d+)?)/))) qty = +m[1];
    if (m) s = s.slice(m[0].length).trim();
    s = s.replace(/^\\(.*?\\)\\s*/, '');
    let unit = null;
    for (const [re, u] of UNIT) if ((m = s.match(re))) { unit = u; s = s.slice(m[0].length).trim(); break; }
    const food = best(s);
    if (!food) return null;
    const keys = unitsOf(food).map(([k]) => k);
    if (unit && !keys.includes(unit)) unit = keys.find((k) => k.startsWith(unit + ',')) || (unit in MASS ? unit : null);
    if (!unit) {
      const t = new Set(words(s));
      unit = Object.keys(food.u).find((k) => !isVol(k) && t.has(sing(k.split(/[ (]/)[0]))) || Object.keys(food.u).find((k) => !isVol(k)) || null;
      if (!unit && qty != null) unit = 'g';
    }
    return { food, qty, unit };
  };
  form.querySelector('[data-read]').addEventListener('click', () => {
    const missed = [];
    let added = 0;
    for (const row of [...rows.querySelectorAll('.row')]) if (!row.querySelector('.food').value.trim()) row.remove();
    for (const line of document.getElementById('paste').value.split(/\\n/)) {
      if (!line.trim()) continue;
      const r = parse(line);
      if (!r) { missed.push(line.trim()); continue; }
      addRow(r.food, r.qty, r.unit);
      added++;
    }
    if (!rows.children.length) addRow();
    label();
    update();
    note.textContent =
      (added ? 'Added ' + added + (added === 1 ? ' ingredient. ' : ' ingredients. ') + 'Check each amount and unit. ' : '') +
      (missed.length ? 'Not found: ' + missed.join('; ') + '. Add these by hand with the closest match.' : '');
  });

  addRow();
  addRow();
  update();
})();
</script>`;
}

const WAKE = `<div class="wake" data-wake hidden>
  <button type="button" aria-pressed="false" data-wake-btn>Keep this screen on</button>
  <p data-wake-note>Try it here: this page stays awake until you turn it off or leave.</p>
</div>
<script>
(() => {
  const box = document.querySelector('[data-wake]');
  if (!box || !('wakeLock' in navigator)) return;
  box.hidden = false;
  const btn = box.querySelector('[data-wake-btn]');
  const note = box.querySelector('[data-wake-note]');
  let lock = null;
  const set = (on) => {
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.textContent = on ? 'Screen stays on' : 'Keep this screen on';
  };
  const request = async () => {
    try {
      lock = await navigator.wakeLock.request('screen');
      set(true);
      lock.addEventListener('release', () => { if (document.visibilityState === 'visible') set(false); });
    } catch {
      note.textContent = 'Your browser did not allow it here. The Auto-Lock setting above always works.';
    }
  };
  btn.addEventListener('click', () => (lock && !lock.released ? (lock.release(), (lock = null), set(false)) : request()));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && btn.getAttribute('aria-pressed') === 'true') request();
  });
})();
</script>`;

function header(placement) {
  return `<div class="wrap">
  <header class="top">
    <a class="brand" href="/" aria-label="Dinner Shelf home"><img src="/logo.svg" width="54" height="34" alt=""><span><i>Dinner</i> Shelf</span></a>
    <nav class="nav" aria-label="Main">
      <a href="/#how">How it works</a>
      <a href="/#planner">Week planner</a>
      <a href="/#tracker">AI food log</a>
      <a href="/#pricing">Pricing</a>
      <a class="cta" href="#download" data-p="${placement}">Get the app</a>
    </nav>
  </header>
</div>`;
}

function band(key) {
  return `<section class="band" id="download" data-section="${key}_cta" aria-labelledby="download-title">
    <h2 id="download-title">Cook more. Scroll less.</h2>
    <p>Save recipes, plan your week and log every meal, cooked or not. Dinner Shelf is on iPhone now, with your first week of Premium free. Android is in testing: join as a tester and your first month is free.</p>
    ${storeButtons(`${key}_cta`)}
    <span class="req">Requires iOS 16.4 or later. Android testers need Android 7.0 or later.</span>
  </section>`;
}

function document_({ title, description, url, robots, graph, extraCss = '', body, current }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${robots === 'noindex' ? '<meta name="robots" content="noindex">' : `<meta name="robots" content="index, follow, max-image-preview:large">\n${headMeta({ title, description, url })}`}
${HEAD_LINKS}
${graph ? jsonLd(graph) : ''}
<style>${CSS}${extraCss}
${shell.consentCss}
${shell.testerCss}
</style>
</head>
<body>
${body}
${footer(current)}
${shell.notice}
${shell.testerDialog}
${shell.consentJs}
${shell.analyticsJs}
${shell.testerJs}
</body>
</html>
`;
}

const img = (src, alt, attrs = '') => {
  const { width, height } = jpegSize(path.join(PUBLIC, 'img', src));
  return `<img src="/img/${src}" width="${width}" height="${height}" alt="${esc(alt)}"${attrs}>`;
};

function guide(g) {
  const url = `${ORIGIN}/${g.slug}/`;
  const fill = (s) => s.replaceAll('{{COUNT}}', String(COUNT));
  const faq = g.faq.map(([q, a]) => [q, fill(a)]);
  const figure = `<figure>${img(g.image.src, g.image.alt, ' loading="lazy" decoding="async"')}</figure>\n`;
  const sections = g.sections
    .map(([h, html]) => {
      const id = h.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const inner = fill(html).replace('{{FIGURE}}', figure).replace('{{WAKELOCK}}', WAKE);
      return `<h2 id="${id}">${esc(h)}</h2>\n${inner}`;
    })
    .join('\n');
  const graph = [
    ORGANIZATION,
    WEBSITE,
    {
      '@type': 'WebPage',
      '@id': `${url}#webpage`,
      url,
      name: g.title,
      description: g.description,
      inLanguage: 'en-US',
      isPartOf: { '@id': WEBSITE['@id'] },
      about: { '@id': APP['@id'] },
      breadcrumb: { '@id': `${url}#breadcrumb` },
      primaryImageOfPage: { '@type': 'ImageObject', url: `${ORIGIN}/img/${g.image.src}` },
    },
    APP,
    breadcrumbs(`${url}#breadcrumb`, [['Home', `${ORIGIN}/`], [LABEL[g.slug], url]]),
    faqPage(`${url}#faq`, faq),
  ];
  const heroText = `<div>
      <p class="kicker">${esc(g.kicker)}</p>
      <h1>${esc(g.h1)}</h1>
      <p class="lede">${esc(fill(g.lede))}</p>
      ${storeButtons(`${g.key}_hero`)}
    </div>`;
  const body = `${header('guide_header')}
<main class="wrap">
  <nav class="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li aria-current="page">${esc(LABEL[g.slug])}</li></ol></nav>
  <section class="hero${g.calculator ? ' solo' : ''}" data-section="${g.key}_intro">
    ${heroText}${g.calculator ? '' : `\n    <figure>${img(g.image.src, g.image.alt, ' fetchpriority="high"')}</figure>`}
  </section>
  ${g.calculator ? calculator() : ''}
  <article class="prose" data-section="${g.key}_guide">
${sections}
  </article>
  <section class="prose" id="faq" data-section="${g.key}_faq" aria-labelledby="faq-title">
    <h2 id="faq-title">Questions, answered</h2>
    <div class="qa-list">
${faq.map(([q, a]) => `      <details class="qa"><summary><h3>${esc(q)}</h3></summary><p>${esc(a)}</p></details>`).join('\n')}
    </div>
  </section>
  <section class="prose" data-section="${g.key}_more" aria-labelledby="more-title">
    <h2 id="more-title">Keep reading</h2>
    <div class="related">
${g.related.map((s) => `      <a href="/${s}/"><b>${esc(LABEL[s])}</b><span>${esc(BLURB[s])}</span></a>`).join('\n')}
    </div>
    <p class="home-link"><a href="/">See everything Dinner Shelf does</a></p>
  </section>
  ${band(g.key)}
</main>`;
  return document_({
    title: g.title,
    description: g.description,
    url,
    graph,
    extraCss: g.calculator ? CALC_CSS : '',
    body,
    current: g.slug,
  });
}

function notFound() {
  const body = `${header('lost_header')}
<main class="wrap">
  <section class="hero solo" data-section="not_found">
    <div>
      <p class="kicker">Page not found</p>
      <h1>This page is not on the shelf</h1>
      <p class="lede">The link may be old, or the address has a typo. Here is where to go instead.</p>
    </div>
  </section>
  <section class="prose" aria-labelledby="go-title">
    <h2 id="go-title" class="vh">Pages to try</h2>
    <div class="related">
      <a href="/"><b>Dinner Shelf</b><span>The recipe saver and AI calorie tracker, from the start.</span></a>
${GUIDES.map(([s, l]) => `      <a href="/${s}/"><b>${esc(l)}</b><span>${esc(BLURB[s])}</span></a>`).join('\n')}
    </div>
    <p class="home-link">Still stuck? Write to <a href="mailto:${SUPPORT}">${SUPPORT}</a>.</p>
  </section>
  ${band('lost')}
</main>`;
  return document_({ title: 'Page not found · Dinner Shelf', robots: 'noindex', body, current: '' });
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function updated(slug) {
  const m = readFileSync(path.join(PUBLIC, slug, 'index.html'), 'utf8').match(/Last updated (\w+) (\d+), (\d{4})/);
  if (!m) return null;
  return `${m[3]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

function sitemap(today) {
  const urls = [
    [`${ORIGIN}/`, today],
    ...GUIDES.map(([s]) => [`${ORIGIN}/${s}/`, today]),
    ...LEGAL.map(([s]) => [`${ORIGIN}/${s}/`, updated(s) ?? today]),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([loc, mod]) => `  <url><loc>${loc}</loc><lastmod>${mod}</lastmod></url>`).join('\n')}
</urlset>
`;
}

const ROBOTS = `User-agent: *
Allow: /
Disallow: /go/
Disallow: /e$
Disallow: /checkout/
Disallow: /offer/
Disallow: /testers/

Sitemap: ${ORIGIN}/sitemap.xml
`;

function llms() {
  const guide = (s) => GUIDE_PAGES.find((g) => g.slug === s);
  return `# Dinner Shelf

> Dinner Shelf is a recipe saver and AI calorie tracker in one iPhone app. It saves recipes from TikTok, Instagram Reels, YouTube and any recipe website as clean recipes with estimated calories per serving, and logs any other meal from a photo or a few words. Made by GrubGuru, doing business as Dinner Shelf, in Vancouver, Canada.

- Platforms: iPhone (App Store, iOS 16.4 or later) now. The Android app is in testing on Google Play; testers sign up on the website and get their first month of Premium free.
- Pricing: free to download, with 10 AI uses a month (recipe imports, photo or text meal logs, calorie counts). Typing recipes and calories in never counts. Premium makes AI unlimited for $8.99 a month or $39.99 a year, with a 7-day free trial.
- Save recipes: share a video or page to the app, or paste a link. It reads the caption, spoken audio, on-screen text and the creator's website, combines up to 6 screenshots into one recipe, scans printed cookbook pages, and accepts recipes typed by hand. A review screen comes before saving.
- Organize and cook: collections, smart collections (Under 30 min, Cooked), cook mode with one step per screen, per-step ingredients, timers and the screen kept on, diet and allergy warnings.
- Plan and shop: a weekly planner with breakfast, lunch, snack and dinner, a daily calorie and macro goal, and a grocery list built from planned meals, merged and sorted by aisle.
- AI food log: photo or text, each item editable, sharing one daily ring with cooked recipes. Calories and macros are estimates, not medical advice.
- Creators: every saved recipe keeps the creator's handle and a link to the original post.
- Contact: ${SUPPORT}

## Guides

${GUIDES.map(([s, l]) => `- [${l}](${ORIGIN}/${s}/): ${guide(s).description}`).join('\n')}

## App

- [Home](${ORIGIN}/): features, pricing and FAQ
- [App Store](${APP_STORE_URL})

## Legal

${LEGAL.map(([s, l]) => `- [${l}](${ORIGIN}/${s}/)`).join('\n')}
`;
}

const write = (rel, text) => {
  if (/—|no-fluff/i.test(text)) throw new Error(`${rel}: em dash or banned phrase`);
  const out = path.join(PUBLIC, rel);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, text);
  console.log(`public/${rel}`);
};

for (const g of GUIDE_PAGES) {
  if (!LABEL[g.slug]) throw new Error(`${g.slug}: not in GUIDES`);
  write(`${g.slug}/index.html`, guide(g));
}
write('404.html', notFound());
write('sitemap.xml', sitemap(UPDATED));
write('robots.txt', ROBOTS);
write('llms.txt', llms());
