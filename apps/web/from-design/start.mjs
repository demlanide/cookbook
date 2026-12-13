// Builds the paid-ads offer pages (dinnershelf.com/start/year/, /start/lifetime/, /start/founding/).
//
//   node from-design/start.mjs
//
// One template, three arms. Each page is written to public/start/<arm>/index.html. The storage notice
// and the visit analytics are lifted from shell.html, so the homepage and these pages stay in step;
// only the notice's sentence changes here, because these pages also load the Meta pixel and Google
// Analytics after OK.
// The page reads GET /offer/status, starts checkout with POST /checkout/start and shows the
// "You're in" state when Stripe sends the buyer back with ?checkout=success.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.join(here, '..');

const PIXEL_ID = '1643199827578255';
const GA_ID = 'G-G4H9L6M08T';
const ENDS_AT = '2027-01-05T07:59:00Z';
const SEATS = 500;
const SUPPORT = 'support@dinnershelf.com';

const PLANS = {
  lifetime: { value: 59, name: 'Premium Lifetime', price: '$59', today: '$59 today, paid once. It never renews.' },
  year: { value: 19.99, name: 'Premium first year', price: '$19.99', was: '$39.99', today: '$19.99 today, then $39.99 a year. Cancel anytime.' },
  month: { value: 4.49, name: 'Premium first month', price: '$4.49', was: '$8.99', today: '$4.49 today, then $8.99 a month. Cancel anytime.' },
};

const ARMS = {
  year: { plans: ['year'], pick: 'year' },
  lifetime: { plans: ['lifetime', 'year'], pick: 'lifetime' },
  founding: { plans: ['lifetime', 'year', 'month'], pick: 'lifetime' },
};

// utm_content slug → headline, as [roman, italic].
const HEADLINES = {
  lockscreen: ['Start January with', 'dinner already planned.'],
  beforeafter: ['312 saved recipes.', 'A week of dinners.'],
  oneapp: ['Four apps to eat better.', 'Or one.'],
  snapit: ['No recipe?', 'Snap it.'],
  dinnertext: ['The 5:42 text.', 'Answered all week.'],
  again: ['The recipe you saved,', 'finally on the table.'],
  typing: ['Log lunch with', 'one photo.'],
  someday: ['Keep the recipes', 'your family asks for.'],
};
const DEFAULT_HEADLINE = ['Save any recipe.', 'Log any meal.'];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The storage notice (styles, markup, script) and the visit analytics script from the homepage shell. */
function fromShell() {
  const shell = readFileSync(path.join(here, 'shell.html'), 'utf8');
  const take = (re, what) => {
    const m = shell.match(re);
    if (!m) throw new Error(`shell.html: ${what} not found`);
    return m[0];
  };
  const css = shell
    .split('\n')
    .filter((l) => /^\.consent|^@media \(max-width: 640px\)\{\.consent/.test(l))
    .join('\n');
  if (!css.includes('.consent{')) throw new Error('shell.html: consent styles not found');
  const notice = take(/<div class="consent"[\s\S]*?<\/div>\s*<\/div>/, 'consent notice');
  const text = take(/<p>We keep[\s\S]*?<\/p>/, 'consent sentence');
  return {
    css,
    notice: notice.replace(
      text,
      '<p>We keep a little data in your browser to count visits. If you choose OK, this page also loads the Meta pixel and Google Analytics to measure our ads, which set Meta and Google cookies. <a href="/cookies">Cookie Policy</a></p>',
    ),
    consentJs: take(/<script>\s*\/\/ Storage notice\.[\s\S]*?<\/script>/, 'storage notice script'),
    analyticsJs: take(/<script>\s*\/\/ Visit analytics[\s\S]*?<\/script>/, 'visit analytics script'),
  };
}

const ICON = {
  lock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"></rect><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"></path></svg>',
  check: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7"></path></svg>',
  play: '<svg width="10" height="10" viewBox="0 0 24 24" fill="#111111" aria-hidden="true"><path d="M8 5v14l11-7z"></path></svg>',
  camera: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"></path><circle cx="12" cy="13" r="3.5"></circle></svg>',
  apple: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"></path></svg>',
};

/** The price block above the email field. */
function offerBlock(arm) {
  const a = ARMS[arm];
  if (arm === 'year') {
    return `<div class="solo">
          <p class="solo-price"><b>$19.99</b><s aria-label="regular price $39.99">$39.99</s><span class="badge">50% off</span></p>
          <p class="solo-note">Your first year of Premium. Then $39.99 a year.</p>
          <input type="hidden" name="plan" value="year">
        </div>`;
  }
  const row = (id) => {
    const on = id === a.pick;
    const lead = arm === 'lifetime' && id === 'lifetime';
    const alt = arm === 'lifetime' && id === 'year';
    const cls = ['plan', on && 'is-on', lead && 'lead', alt && 'alt'].filter(Boolean).join(' ');
    const input = `<input type="radio" name="plan" value="${id}"${on ? ' checked' : ''}>`;
    if (id === 'lifetime') {
      return `<label class="${cls}" data-plan="lifetime">${input}<span class="dot" aria-hidden="true"></span>
            <span class="plan-main"><span class="plan-name">Lifetime</span><span class="plan-note seats" data-seats>Limited to ${SEATS} founding seats</span></span>
            <span class="plan-price"><b>$59</b><small>once</small></span>
          </label>`;
    }
    if (alt) {
      return `<label class="${cls}" data-plan="year">${input}<span class="dot" aria-hidden="true"></span>
            <span class="plan-main"><span class="plan-name">Or first year <span class="badge">50% off</span></span><span class="plan-note">then $39.99 a year</span></span>
            <span class="plan-price"><b>$19.99</b><s aria-label="regular price $39.99">$39.99</s></span>
          </label>`;
    }
    const p = PLANS[id];
    const name = id === 'year' ? 'First year' : 'First month';
    const then = id === 'year' ? 'then $39.99 a year' : 'then $8.99 a month';
    return `<label class="${cls}" data-plan="${id}">${input}<span class="dot" aria-hidden="true"></span>
            <span class="plan-main"><span class="plan-name">${name} <span class="badge">50% off</span></span><span class="plan-note">${then}</span></span>
            <span class="plan-price"><b>${p.price}</b><s aria-label="regular price ${p.was}">${p.was}</s></span>
          </label>`;
  };
  const dated = a.plans.filter((id) => id !== 'month');
  const monthly = a.plans.includes('month')
    ? `\n          <p class="plans-sub">Or start monthly</p>\n          ${row('month')}`
    : '';
  return `<div class="plans" role="radiogroup" aria-labelledby="offer-name">
          ${dated.map(row).join('\n          ')}${monthly}
        </div>`;
}

const FAQ = [
  [
    'What do I get?',
    'Dinner Shelf Premium: unlimited recipe imports from TikTok, Instagram, YouTube and almost any recipe site, the AI food log from a photo or a few words with estimated calories and macros, estimated calories for your own recipes, and ingredient swaps for allergies and diets. The week planner and grocery list come with it.',
  ],
  [
    'How do I get the app after paying?',
    'When checkout is done, this page links you to Dinner Shelf on the App Store. Install it, sign in with the email you paid with, and Premium is already on your account.',
  ],
  [
    'Can I cancel?',
    'Yes. The yearly and monthly plans renew until you cancel, which you can do anytime in the app in Profile, Manage subscription. Premium stays on until the end of the period you paid for. Lifetime is one payment and never renews. Within 14 days of your first payment you can also ask for a full refund.',
  ],
  [
    'What happens when the offer ends?',
    'The founding member price, the first year for $19.99 and lifetime for $59, ends on Monday, January 4, 2027 at 11:59 pm Pacific, and lifetime also closes once its 500 seats are taken. If you joined before then, you keep what you paid for: the first year renews at $39.99 a year and lifetime stays paid. After that, Premium is $39.99 a year. Half off the first month, $4.49 and then $8.99 a month, is our standing welcome offer and does not end on January 4.',
  ],
  [
    'Is Android supported?',
    'iPhone today, Android coming. Premium belongs to your email, so when the Android app is out you sign in with the same email.',
  ],
];

function page(arm, shell) {
  const year = new Date().getFullYear();
  const config = {
    arm,
    pick: ARMS[arm].pick,
    plans: Object.fromEntries(Object.entries(PLANS).map(([k, v]) => [k, { value: v.value, name: v.name, today: v.today }])),
    pixel: PIXEL_ID,
    ga: GA_ID,
    endsAt: ENDS_AT,
    seats: SEATS,
    support: SUPPORT,
  };
  const faq = FAQ.map(
    ([q, a], i) => `<details class="faq"${i === 0 ? ' open' : ''}>
          <summary><h3>${esc(q)}</h3><span class="faq-icon" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"></path></svg></span></summary>
          <p>${esc(a)}</p>
        </details>`,
  ).join('\n        ');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Dinner Shelf: founding member price</title>
<meta name="description" content="Recipe saver and AI calorie tracker for iPhone. Founding member price until January 4: the first year for $19.99, or lifetime for $59.">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#FFFFFF">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.png" sizes="48x48" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bodoni+Moda:ital,opsz,wght@0,6..96,500;1,6..96,500&amp;family=Jost:wght@400;500;600&amp;display=swap" rel="stylesheet">
<style>
html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;background:#FFFFFF;color:#111111;font-family:Jost,system-ui,sans-serif;font-size:16px;line-height:1.6;caret-color:#9C4126}
::selection{background:#F8E9E4;color:#111111}
a{color:#111111;text-underline-offset:3px}a:hover{color:#9C4126}
img{max-width:100%;display:block}
[hidden]{display:none !important}
:focus-visible{outline:2px solid #9C4126;outline-offset:3px}
h1,h2,h3,p{margin:0}
p{text-wrap:pretty}
i{font-style:italic}
.serif{font-family:'Bodoni Moda',serif;font-weight:500}
.wrap{max-width:1200px;margin:0 auto;padding:0 clamp(20px,5vw,48px);box-sizing:border-box}
.d-only{display:none}
@media (min-width: 900px){.d-only{display:block}.m-only{display:none !important}}

/* Top bar: the brand only, no way off the page. */
.top{display:flex;align-items:center;gap:10px;padding-top:14px;padding-bottom:6px}
.top img{width:44px;height:28px}
.top span{font-family:'Bodoni Moda',serif;font-size:22px;letter-spacing:-0.01em}

/* First screen. */
.hero{display:grid;grid-template-columns:minmax(0,1fr);gap:40px;padding-top:12px;padding-bottom:56px}
.pitch{display:flex;flex-direction:column;gap:14px;max-width:560px}
h1{font-family:'Bodoni Moda',serif;font-weight:500;font-size:clamp(33px,9.2vw,64px);line-height:1;letter-spacing:-0.025em;text-wrap:balance}
.what{font-size:16px;line-height:1.45;color:#3A3A37}
.offer{display:flex;flex-direction:column;gap:10px;margin-top:4px}
.offer-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;font-size:14px}
.offer-head b{font-weight:600}
.ends{color:#9C4126;font-weight:500;white-space:nowrap}
.cancelled{padding:10px 14px;border-radius:14px;background:#F4F4F2;font-size:14px;line-height:1.45;color:#3A3A37}
.badge{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:10px;background:#F8E9E4;color:#9C4126;font-family:Jost,system-ui,sans-serif;font-size:11px;font-weight:600;letter-spacing:.04em;vertical-align:2px;white-space:nowrap}

.solo{padding:16px 18px;border-radius:24px;background:#F4F4F2;display:flex;flex-direction:column;gap:4px}
.solo-price{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
.solo-price b{font-family:'Bodoni Moda',serif;font-weight:500;font-size:46px;line-height:1;letter-spacing:-0.02em}
.solo-price s{font-size:17px;color:#666660}
.solo-price .badge{align-self:center;vertical-align:0}
.solo-note{font-size:14px;color:#3A3A37}

.plans{display:flex;flex-direction:column;gap:8px}
.plan{position:relative;display:grid;grid-template-columns:20px minmax(0,1fr) auto;align-items:center;gap:12px;min-height:60px;padding:10px 16px;box-sizing:border-box;border:1px solid #E0E0DC;border-radius:20px;background:#FFFFFF;cursor:pointer;transition:border-color .15s,box-shadow .15s}
.plan input{position:absolute;opacity:0;width:1px;height:1px;margin:0;pointer-events:none}
.plan .dot{width:20px;height:20px;border-radius:10px;border:1.5px solid #B4B3AD;box-sizing:border-box;transition:border-width .15s,border-color .15s}
.plan.is-on{border-color:#111111;box-shadow:inset 0 0 0 1px #111111}
.plan.is-on .dot{border:6px solid #111111}
.plan:hover:not(.is-on):not(.is-off){border-color:#B4B3AD}
.plan:focus-within{outline:2px solid #9C4126;outline-offset:3px}
.plan:focus-within:not(:has(:focus-visible)){outline:none}
.plans-sub{margin:4px 0 -2px;font-size:13px;color:#666660}
.plan-main{display:flex;flex-direction:column;gap:1px;min-width:0}
.plan-name{font-size:16px;font-weight:600;line-height:1.3}
.plan-note{font-size:13px;line-height:1.35;color:#666660}
.plan-note.seats{color:#9C4126;font-weight:500}
.plan-price{display:flex;flex-direction:column;align-items:flex-end;line-height:1}
.plan-price b{font-family:'Bodoni Moda',serif;font-weight:500;font-size:26px;letter-spacing:-0.01em}
.plan-price s,.plan-price small{margin-top:3px;font-size:13px;color:#666660}
.plan.lead{min-height:76px;background:#F4F4F2;border-color:#F4F4F2}
.plan.lead.is-on{border-color:#111111;background:#FFFFFF}
.plan.lead .plan-name{font-size:18px}
.plan.lead .plan-price b{font-size:38px}
.plan.alt{min-height:52px;padding-top:8px;padding-bottom:8px}
.plan.alt .plan-name{font-size:15px;font-weight:500}
.plan.alt .plan-price b{font-size:21px}
.plan.is-off{cursor:default;background:#FFFFFF;border-color:#E0E0DC;box-shadow:none}
.plan.is-off .plan-name,.plan.is-off .plan-price{opacity:.45}
.plan.is-off .plan-price b{text-decoration:line-through;text-decoration-thickness:1px}
.plan.is-off .dot{border-color:#E0E0DC}
.plan.is-off .plan-note.seats{color:#3A3A37}

form{display:flex;flex-direction:column;gap:10px}
.field{display:flex;flex-direction:column;gap:5px;font-size:13px;color:#666660}
.field input{height:54px;padding:0 22px;border-radius:27px;border:1px solid #D8D7D2;background:#FFFFFF;font:inherit;font-size:16px;color:#111111;outline:0;box-sizing:border-box;width:100%;transition:border-color .15s}
.field input::placeholder{color:#767670}
.field input:focus{border-color:#111111}
.field input[aria-invalid="true"]{border-color:#9C4126}
.err{padding:10px 14px;border-radius:14px;background:#F8E9E4;color:#9C4126;font-size:14px;line-height:1.45}
.err a{color:#9C4126;font-weight:600}
.go{height:56px;border:0;border-radius:28px;background:#111111;color:#FFFFFF;font:inherit;font-size:16px;font-weight:500;display:flex;align-items:center;justify-content:center;gap:10px;cursor:pointer;transition:background-color .15s,transform .1s;text-decoration:none;-webkit-tap-highlight-color:transparent}
.go:hover{background:#2B2B29;color:#FFFFFF}
.go:active{transform:scale(.99)}
.go[disabled]{opacity:.65;cursor:default;transform:none}
.fine{font-size:13px;line-height:1.45;color:#666660;text-align:center}

.closed{padding:20px;border-radius:24px;background:#F4F4F2;display:flex;flex-direction:column;gap:12px}
.closed h2{font-family:'Bodoni Moda',serif;font-weight:500;font-size:28px;line-height:1.1}
.closed p{font-size:15px;line-height:1.55;color:#3A3A37}

/* The desktop picture beside the form, echoing the homepage's first screen. */
.visual{position:relative;min-height:600px}
.visual > img{position:absolute;inset:0 0 0 12%;width:88%;height:100%;object-fit:cover;border-radius:34px}
.float{position:absolute;padding:12px 14px;border-radius:20px;background:#FFFFFF;box-shadow:0 18px 40px rgba(17,17,17,.14);display:flex;align-items:center;gap:12px}
.float img{width:44px;height:44px;border-radius:22px;object-fit:cover}
.float b{display:block;font-size:14px;font-weight:600}
.float span{font-size:13px;color:#666660}
.float.a{left:0;top:64px;animation:dsFloatA 7s ease-in-out infinite}
.float.b{right:-8px;bottom:56px;width:250px;flex-direction:column;align-items:stretch;gap:8px;animation:dsFloatB 8s ease-in-out infinite}
.kcal{font-family:'Bodoni Moda',serif;font-size:34px;line-height:1}
.kcal small{font-family:Jost,sans-serif;font-size:13px;color:#666660}
@keyframes dsFloatA{0%,100%{transform:translate3d(0,0,0) rotate(-1.2deg)}50%{transform:translate3d(4px,-12px,0) rotate(.6deg)}}
@keyframes dsFloatB{0%,100%{transform:translate3d(0,0,0) rotate(1deg)}50%{transform:translate3d(-5px,-14px,0) rotate(-.8deg)}}
@media (prefers-reduced-motion: reduce){.float{animation:none !important}html{scroll-behavior:auto}}

/* Below the first screen. */
.proof{display:grid;grid-template-columns:minmax(0,1fr);gap:28px;padding-top:clamp(56px,8vw,104px)}
.proof-text{display:flex;flex-direction:column;gap:14px;max-width:500px}
h2{font-family:'Bodoni Moda',serif;font-weight:500;font-size:clamp(32px,4.4vw,54px);line-height:1.04;letter-spacing:-0.02em;text-wrap:balance}
.lede{font-size:17px;line-height:1.6;color:#3A3A37}
.small{font-size:13px;line-height:1.5;color:#666660}
.card{border-radius:34px;padding:14px;box-sizing:border-box;background:#F4F4F2}
.card.dark{background:#111111}
.shot{position:relative;height:clamp(300px,42vw,380px);border-radius:24px;overflow:hidden}
.shot > img{width:100%;height:100%;object-fit:cover}
.chip{position:absolute;left:14px;top:14px;height:32px;padding:0 12px;border-radius:16px;background:#FFFFFF;font-size:12px;font-weight:600;display:flex;align-items:center;gap:6px}
.chip.ink{background:#111111;color:#FFFFFF;height:30px;font-size:11px;letter-spacing:.04em}
.sheet{position:absolute;left:12px;right:12px;bottom:12px;padding:12px 14px;border-radius:18px;background:#FFFFFF;display:flex;flex-direction:column;gap:8px;color:#111111}
.sheet-title{font-family:'Bodoni Moda',serif;font-size:19px}
.pills{display:flex;flex-wrap:wrap;gap:4px}
.pills span{height:24px;padding:0 9px;border-radius:12px;background:#F4F4F2;font-size:11px;font-weight:500;display:flex;align-items:center}
.tag{position:absolute;height:28px;padding:0 10px;border-radius:14px;background:rgba(255,255,255,.94);color:#111111;font-size:11px;font-weight:600;white-space:nowrap;display:flex;align-items:center;gap:6px;box-shadow:0 4px 14px rgba(0,0,0,.18)}
.tag::before{content:"";width:6px;height:6px;border-radius:3px;background:#9C4126}
.tag em{font-style:normal;font-weight:500;color:#666660}
.corners{position:absolute;left:18%;top:14%;right:18%;bottom:48%;pointer-events:none}
.corners i{position:absolute;width:24px;height:24px;border:0 solid #FFFFFF}
.corners i:nth-child(1){left:0;top:0;border-left-width:2.5px;border-top-width:2.5px;border-radius:8px 0 0 0}
.corners i:nth-child(2){right:0;top:0;border-right-width:2.5px;border-top-width:2.5px;border-radius:0 8px 0 0}
.corners i:nth-child(3){left:0;bottom:0;border-left-width:2.5px;border-bottom-width:2.5px;border-radius:0 0 0 8px}
.corners i:nth-child(4){right:0;bottom:0;border-right-width:2.5px;border-bottom-width:2.5px;border-radius:0 0 8px 0}
.macros{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.macros span{display:flex;flex-direction:column;gap:5px;font-size:11px}
.macros span span{flex-direction:row;justify-content:space-between}
.macros span span b{font-weight:600}
.bar{height:5px;border-radius:3px;background:#EDEDEA;overflow:hidden;display:block}
.bar i{display:block;height:5px;border-radius:3px}
.week{padding:clamp(16px,3vw,24px);display:flex;flex-direction:column;gap:14px}
.week-head{display:flex;justify-content:space-between;align-items:center;gap:10px}
.week-head small{display:block;font-size:11px;font-weight:500;letter-spacing:.2em;text-transform:uppercase;color:#666660}
.week-head .serif{font-style:italic;font-size:28px;line-height:1.1}
.week-head > span:last-child{height:36px;padding:0 14px;border-radius:18px;border:1px solid #111111;background:#FFFFFF;font-size:13px;font-weight:500;display:flex;align-items:center;white-space:nowrap}
.days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px}
.days span{height:54px;border-radius:27px;border:1px solid #E6E6E3;background:#FFFFFF;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.15}
.days span small{font-size:10px;font-weight:500;letter-spacing:.06em;text-transform:uppercase;opacity:.8}
.days span b{font-size:15px;font-weight:600}
.days span.on{background:#111111;border-color:#111111;color:#FFFFFF}
.meals{border-radius:24px;background:#FFFFFF;padding:4px 16px 12px}
.meal{display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid #EDEDEA}
.meal img{flex:0 0 44px;width:44px;height:44px;border-radius:22px;object-fit:cover}
.meal > span{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.meal small{font-size:10px;font-weight:500;letter-spacing:.16em;text-transform:uppercase;color:#666660}
.meal .serif{font-size:16px;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.meal > em{font-style:normal;font-size:13px;font-weight:500;color:#666660;white-space:nowrap}
.total{display:flex;justify-content:space-between;padding-top:12px;font-size:13px}
.total span:first-child{color:#666660}
.total span:last-child{font-weight:600}
.groceries{border-radius:24px;background:#FFFFFF;padding:12px 16px;display:flex;flex-direction:column}
.groceries > b{display:flex;justify-content:space-between;font-family:'Bodoni Moda',serif;font-weight:500;font-size:18px;padding-bottom:6px}
.groceries > b small{font-family:Jost,sans-serif;font-size:12px;font-weight:500;color:#666660;align-self:center}
.groceries > span{display:flex;align-items:center;gap:10px;padding:7px 0;font-size:14px;border-top:1px solid #EDEDEA}
.groceries > span i{width:16px;height:16px;border-radius:8px;border:1.5px solid #B4B3AD;box-sizing:border-box}
.groceries > span.done i{background:#111111;border-color:#111111}
.groceries > span.done{color:#767670;text-decoration:line-through}
.groceries > span em{margin-left:auto;font-style:normal;font-size:12px;color:#666660}

.steps-band{margin-top:clamp(64px,9vw,120px);background:#F4F4F2}
.steps{padding-top:clamp(56px,7vw,88px);padding-bottom:clamp(56px,7vw,88px);display:flex;flex-direction:column;gap:32px}
.steps ol{margin:0;padding:0;list-style:none;display:grid;grid-template-columns:minmax(0,1fr);gap:14px}
.steps li{padding:22px 22px 24px;border-radius:28px;background:#FFFFFF;display:grid;grid-template-columns:44px minmax(0,1fr);gap:4px 14px;align-items:baseline}
.steps li > span{grid-row:span 2;font-family:'Bodoni Moda',serif;font-style:italic;font-size:40px;line-height:.9;color:#9C4126}
.steps li b{font-size:18px;font-weight:600;line-height:1.3}
.steps li p{font-size:15px;line-height:1.55;color:#3A3A37}
.refund{margin-top:8px;display:flex;flex-direction:column;gap:6px}
.refund b{font-family:'Bodoni Moda',serif;font-weight:500;font-size:clamp(24px,3vw,30px);line-height:1.15}
.refund p{font-size:16px;color:#3A3A37}

.faq-sec{padding-top:clamp(56px,8vw,104px);display:grid;grid-template-columns:minmax(0,1fr);gap:20px}
summary{list-style:none}
summary::-webkit-details-marker{display:none}
details.faq{border-bottom:1px solid #E0E0DC}
details.faq summary{padding:20px 0;display:flex;justify-content:space-between;align-items:center;gap:16px;cursor:pointer}
details.faq h3{font-size:clamp(17px,1.8vw,19px);font-weight:500;line-height:1.35}
.faq-icon{flex:0 0 36px;height:36px;box-sizing:border-box;border-radius:18px;border:1px solid #E0E0DC;display:flex;align-items:center;justify-content:center;transition:transform .2s}
details.faq[open] .faq-icon{transform:rotate(45deg)}
details.faq p{padding:0 52px 22px 0;font-size:16px;line-height:1.65;color:#3A3A37}

.last{margin-top:clamp(56px,8vw,104px);padding:clamp(32px,5vw,56px);border-radius:34px;background:#111111;color:#FFFFFF;display:flex;flex-direction:column;align-items:flex-start;gap:18px}
.last h2{color:#FFFFFF;max-width:640px}
.last p{color:#D8D7D2;font-size:16px;max-width:560px}
.last .go{background:#FFFFFF;color:#111111;padding:0 28px}
.last .go:hover{background:#EDEDEA;color:#111111}

footer{margin-top:clamp(56px,8vw,96px);border-top:1px solid #E0E0DC}
.foot{padding-top:28px;padding-bottom:calc(40px + env(safe-area-inset-bottom));display:flex;flex-wrap:wrap;gap:10px 22px;font-size:14px}
.foot a{color:#3A3A37;text-decoration:none}.foot a:hover{color:#9C4126;text-decoration:underline}
.foot small{flex-basis:100%;color:#666660;font-size:13px;padding-top:8px}

/* After payment. */
.after{max-width:620px;margin:0 auto;padding:clamp(20px,5vw,56px) clamp(20px,5vw,48px) 24px;box-sizing:border-box;display:flex;flex-direction:column;gap:18px}
.arches{display:flex;align-items:flex-end;gap:10px;height:118px}
.arches img{object-fit:cover;border-radius:48px 48px 12px 12px;animation:dsRise .7s cubic-bezier(.2,.7,.2,1) both}
.arches img:nth-child(1){width:64px;height:92px}
.arches img:nth-child(2){width:84px;height:118px;animation-delay:.08s}
.arches img:nth-child(3){width:64px;height:80px;animation-delay:.16s}
@keyframes dsRise{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion: reduce){.arches img{animation:none}}
.paid{display:inline-flex;align-items:center;gap:8px;align-self:flex-start;height:32px;padding:0 14px;border-radius:16px;background:#F4F4F2;font-size:13px;font-weight:600}
.after h1{font-size:clamp(48px,13vw,76px)}
.after .lede{font-size:18px}
.next{padding:22px;border-radius:28px;background:#F4F4F2;display:flex;flex-direction:column;gap:16px}
.next > b{font-size:17px;font-weight:600}
.next ol{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:16px}
.next li{display:grid;grid-template-columns:34px minmax(0,1fr);gap:4px 12px;align-items:start}
.next li > span{grid-row:span 2;width:34px;height:34px;border-radius:17px;background:#111111;color:#FFFFFF;font-size:15px;font-weight:600;display:flex;align-items:center;justify-content:center}
.next li p{font-size:15px;line-height:1.5;color:#3A3A37}
.next li b{font-size:16px;font-weight:600;line-height:1.35;padding-top:5px}
.store{justify-self:start;height:56px;margin-top:8px;padding:0 20px 0 16px;box-sizing:border-box;border-radius:16px;background:#111111;color:#FFFFFF;text-decoration:none;display:inline-flex;align-items:center;gap:10px}
.store:hover{color:#FFFFFF;background:#2B2B29}
.store > span{display:flex;flex-direction:column;line-height:1.1}
.store small{font-size:11px;opacity:.75}
.store b{font-size:18px;font-weight:600}

@media (min-width: 900px){
  .top{padding-top:24px}
  .hero{grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:center;gap:72px;padding-top:40px;padding-bottom:96px}
  .pitch{gap:18px}
  .what{font-size:19px}
  .proof{grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);align-items:center;gap:72px}
  .proof.flip .proof-text{order:2}
  .steps ol{grid-template-columns:repeat(3,minmax(0,1fr))}
  .steps li{grid-template-columns:minmax(0,1fr);gap:10px}
  .steps li > span{grid-row:auto;font-size:52px}
  .faq-sec{grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr);gap:72px}
}
/* Short phone screens (and in-app browsers, whose bars take a slice): the form moves up. */
@media (max-width: 899px) and (max-height: 760px){
  .top{padding-top:10px;padding-bottom:2px}
  .top img{width:38px;height:24px}
  .top span{font-size:20px}
  .hero{padding-top:6px}
  .pitch{gap:10px}
  h1{font-size:clamp(28px,8.2vw,34px)}
  .what{font-size:15px}
  .offer{gap:8px}
  .plans{gap:6px}
  .plan{min-height:50px;padding-top:7px;padding-bottom:7px}
  .plan-price b{font-size:22px}
  .plan.lead{min-height:62px}
  .plan.lead .plan-price b{font-size:32px}
  .plans-sub{margin:2px 0 -2px}
  .solo{padding:12px 16px}
  .solo-price b{font-size:40px}
  .field{font-size:0;gap:0}
  .field input{height:50px}
  .go{height:52px}
}
@media (max-width: 370px){
  h1{font-size:30px}
  .plan{gap:10px;padding:10px 12px}
  .plan-price b{font-size:22px}
  .plan.lead .plan-price b{font-size:32px}
}
${shell.css}
/* On these pages the notice stays small on a phone, so it covers as little of the form as it can. */
@media (max-width: 640px){.consent{bottom:10px;width:calc(100vw - 20px);padding:12px 14px 10px;gap:8px;border-radius:20px}.consent p{font-size:12.5px;line-height:1.4}.consent-ok{height:40px}.consent-no{min-height:40px}}
</style>
</head>
<body>
<div data-view="offer">
<header class="wrap top"><img src="/logo.svg" alt=""><span>Dinner Shelf</span></header>
<main>
  <div data-section="start_hero">
  <section class="wrap hero" id="offer">
    <div class="pitch">
      <h1 id="headline">${esc(DEFAULT_HEADLINE[0])} <i>${esc(DEFAULT_HEADLINE[1])}</i></h1>
      <script>(()=>{const H=${JSON.stringify(HEADLINES)};let k=null;try{k=new URLSearchParams(location.search).get('utm_content');if(!k&&localStorage.getItem('ds_consent')==='yes')k=JSON.parse(sessionStorage.getItem('ds_start')||'{}').utm_content}catch{}k=String(k||'').toLowerCase();const s=Object.keys(H).find((x)=>k===x||k.startsWith(x+'_')||k.startsWith(x+'-'));if(!s)return;const e=document.getElementById('headline'),i=document.createElement('i');e.textContent=H[s][0]+' ';i.textContent=H[s][1];e.append(i)})()</script>
      <p class="what">Recipe saver and AI calorie tracker for iPhone.</p>
      <div class="offer" data-open>
        <div class="offer-head"><b id="offer-name">Founding member price</b><span class="ends" data-ends>Ends Jan 4</span></div>
        <p class="cancelled" data-cancelled hidden>Checkout closed before payment, so nothing was charged. Your price is still here.</p>
        ${offerBlock(arm)}
        <form data-form novalidate>
          <label class="field">Email, to sign in to the app<input type="email" name="email" aria-label="Email, to sign in to the app" autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false" placeholder="you@example.com" required aria-describedby="form-err"></label>
          <p class="err" id="form-err" data-err role="alert" hidden></p>
          <button type="submit" class="go" data-go>${ICON.lock}<span>Continue to secure checkout</span></button>
          <p class="fine"><span data-today>${esc(PLANS[ARMS[arm].pick].today)}</span> Paid with Stripe. 14-day money-back.</p>
        </form>
      </div>
      <div class="closed" data-closed hidden>
        <h2>The founding member price has ended.</h2>
        <p>Premium is $39.99 a year, starting with 7 days free, or $8.99 a month, and the first month can still be half off at $4.49. The free plan includes 10 AI uses a month.</p>
        <a class="go" href="/">See Dinner Shelf</a>
      </div>
    </div>
    <div class="visual d-only" aria-hidden="true">
      <img src="/img/salmon.jpg" alt="" loading="lazy">
      <div class="float a"><img src="/img/beef.jpg" alt="" loading="lazy"><div><b>Saved from TikTok</b><span>Beef Ragù Pappardelle · 620 kcal est.</span></div></div>
      <div class="float b"><div style="display:flex;gap:12px;align-items:center"><img src="/img/eggs.jpg" alt="" loading="lazy"><div><b>Logged from a photo</b><span>Eggs, toast &amp; oat latte</span></div></div><div class="kcal">450 <small>kcal, estimated</small></div></div>
    </div>
  </section>
  </div>

  <div data-section="start_save">
  <section class="wrap proof">
    <div class="proof-text">
      <h2>Any TikTok, Reel or link becomes <i>a recipe</i>.</h2>
      <p class="lede">Share a Reel, a TikTok, a YouTube video or a recipe site to Dinner Shelf. It writes out the ingredients, the steps and the estimated calories per serving, ready to plan and cook.</p>
    </div>
    <div class="card">
      <div class="shot">
        <img src="/img/beef.jpg" alt="A bowl of pappardelle with beef ragù" loading="lazy">
        <span class="chip" aria-hidden="true">${ICON.play}TikTok · 0:58</span>
        <span class="sheet" aria-hidden="true"><span class="sheet-title">Beef Ragù Pappardelle</span><span class="pills"><span>11 ingredients</span><span>7 steps</span><span>620 kcal est. / serving</span></span></span>
      </div>
    </div>
  </section>
  </div>

  <div data-section="start_plan">
  <section class="wrap proof flip">
    <div class="proof-text">
      <h2>Plan the week. <i>Get the grocery list.</i></h2>
      <p class="lede">Drop your saved recipes into the days of the week and watch each day's estimated calories add up. One tap turns the week into a grocery list.</p>
    </div>
    <div class="card week" aria-hidden="true">
      <div class="week-head"><span><small>Week of Jan 4 to 10</small><span class="serif">Meals</span></span><span>Auto-fill free days</span></div>
      <div class="days"><span><small>Mon</small><b>4</b></span><span><small>Tue</small><b>5</b></span><span><small>Wed</small><b>6</b></span><span class="on"><small>Thu</small><b>7</b></span><span><small>Fri</small><b>8</b></span><span><small>Sat</small><b>9</b></span><span><small>Sun</small><b>10</b></span></div>
      <div class="meals">
        <div class="meal"><img src="/img/eggs.jpg" alt="" loading="lazy"><span><small>Breakfast</small><span class="serif">Avocado &amp; Egg Toast</span></span><em>410 kcal</em></div>
        <div class="meal"><img src="/img/buddha.jpg" alt="" loading="lazy"><span><small>Lunch</small><span class="serif">Rainbow Buddha Bowl</span></span><em>520 kcal</em></div>
        <div class="meal"><img src="/img/beef.jpg" alt="" loading="lazy"><span><small>Dinner</small><span class="serif">Beef Ragù Pappardelle</span></span><em>620 kcal</em></div>
        <div class="total"><span>Thursday · goal 2,100 kcal</span><span>1,550 kcal est.</span></div>
      </div>
      <div class="groceries"><b>Groceries <small>14 items</small></b><span class="done"><i></i>Pappardelle<em>400 g</em></span><span><i></i>Beef chuck<em>600 g</em></span><span><i></i>Avocados<em>2</em></span></div>
    </div>
  </section>
  </div>

  <div data-section="start_log">
  <section class="wrap proof">
    <div class="proof-text">
      <h2>Log any meal <i>from a photo</i>.</h2>
      <p class="lede">Snap your plate, or type a few words like 2 eggs, toast and a latte. AI lists each item with estimated calories and macros, and you can fix any of them before it goes in your day.</p>
      <p class="small">Calories are estimated from your photo, description or recipe and aren't medical advice.</p>
    </div>
    <div class="card dark">
      <div class="shot">
        <img src="/img/eggs.jpg" alt="Photo of a breakfast plate with fried eggs, toast and avocado" loading="lazy">
        <span class="chip ink" aria-hidden="true">${ICON.camera}Scanned from a photo</span>
        <span class="corners" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
        <span class="tag" style="left:22%;top:25%" aria-hidden="true">Fried eggs<em>180</em></span>
        <span class="tag" style="right:12%;top:36%" aria-hidden="true">Sourdough<em>120</em></span>
        <span class="tag" style="left:28%;top:46%" aria-hidden="true">Oat latte<em>150</em></span>
        <div class="sheet" aria-hidden="true">
          <span style="display:flex;justify-content:space-between;align-items:baseline"><span class="kcal" style="font-size:26px">450 <small>kcal, estimated</small></span><span style="font-size:11px;color:#666660">3 items found</span></span>
          <span class="macros">
            <span><span><span style="color:#666660">Protein</span><b>19 g</b></span><i class="bar"><i style="width:45%;background:#111111"></i></i></span>
            <span><span><span style="color:#666660">Carbs</span><b>44 g</b></span><i class="bar"><i style="width:70%;background:#C98F6B"></i></i></span>
            <span><span><span style="color:#666660">Fat</span><b>21 g</b></span><i class="bar"><i style="width:55%;background:#D8B79A"></i></i></span>
          </span>
        </div>
      </div>
    </div>
  </section>
  </div>

  <div data-section="start_steps" data-offer-only>
  <div class="steps-band">
    <section class="wrap steps">
      <h2>After you pay</h2>
      <ol>
        <li><span>1</span><b>Pay on the secure Stripe page</b><p>Stripe handles your card. We never see or store your card details.</p></li>
        <li><span>2</span><b>Get Dinner Shelf on the App Store</b><p>This page links you straight to it when checkout is done.</p></li>
        <li><span>3</span><b>Sign in with the same email</b><p>Premium is already on your account when you open the app.</p></li>
      </ol>
      <div class="refund"><b>14 days to change your mind.</b><p>If Dinner Shelf isn't for you, email <a href="mailto:${SUPPORT}">${SUPPORT}</a> within 14 days of your first payment and we refund it in full.</p></div>
    </section>
  </div>
  </div>

  <div data-section="start_faq">
  <section class="wrap faq-sec">
    <h2>Questions, <i>answered</i></h2>
    <div>
        ${faq}
    </div>
  </section>
  </div>

  <div class="wrap" data-offer-only>
    <section class="last">
      <h2>Founding member price, <i>until Jan 4</i>.</h2>
      <p>Pick your plan, enter your email and pay on the next page. Then get the app and sign in.</p>
      <a class="go" href="#offer" data-to-form>Back to the offer</a>
    </section>
  </div>
</main>
</div>

<div data-view="done" hidden>
<header class="wrap top"><img src="/logo.svg" alt=""><span>Dinner Shelf</span></header>
<main class="after">
  <div class="arches" aria-hidden="true"><img src="/img/beef.jpg" alt=""><img src="/img/salmon.jpg" alt=""><img src="/img/eggs.jpg" alt=""></div>
  <span class="paid">${ICON.check}Payment received</span>
  <h1>You’re <i>in</i>.</h1>
  <p class="lede">Premium is on <b data-done-email>the email you paid with</b>. <span data-done-plan></span></p>
  <section class="next" aria-labelledby="next-title">
    <b id="next-title">One step left. It takes under 5 minutes.</b>
    <ol>
      <li><span>1</span><b>Get Dinner Shelf on the App Store</b><a class="store" href="/go/ios?p=start_success" aria-label="Download on the App Store">${ICON.apple}<span><small>Download on the</small><b>App Store</b></span></a></li>
      <li><span>2</span><b>Open it and sign in with the same email</b><p>Premium is already there. Nothing to restore or redeem.</p></li>
    </ol>
  </section>
  <p class="small">On Android? iPhone today, Android coming. Sign in with the same email when it's out.</p>
  <p style="font-size:15px;color:#3A3A37">Something not right? Write to <a href="mailto:${SUPPORT}?subject=My%20Dinner%20Shelf%20purchase">${SUPPORT}</a> and a person answers.</p>
</main>
</div>

<footer>
  <nav class="wrap foot" aria-label="Legal">
    <a href="/terms">Terms of use</a>
    <a href="/privacy">Privacy policy</a>
    <a href="/health-data">Consumer health data</a>
    <a href="/cookies">Cookie Policy</a>
    <a href="#cookie-settings">Cookie settings</a>
    <a href="mailto:${SUPPORT}">${SUPPORT}</a>
    <small>© ${year} GrubGuru, doing business as Dinner Shelf · Vancouver, British Columbia, Canada</small>
  </nav>
</footer>
${shell.notice}
${shell.consentJs}
${shell.analyticsJs}
<script>
// The offer: live seats and status, checkout, the return from Stripe and, only after OK on the
// storage notice, the Meta pixel and Google Analytics. Before OK or after No thanks nothing goes to
// Meta or Google Analytics.
(() => {
  const C = ${JSON.stringify(config)};
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const consent = () => (window.dsConsent ? window.dsConsent() : null);
  const gpc = navigator.globalPrivacyControl === true;
  const adConsent = () => (gpc ? 'no' : consent());
  const q = new URLSearchParams(location.search);

  // Campaign tags, kept in this tab so they survive a trip to Stripe and back; written to the
  // browser only after OK, like every other item on this site.
  const KEY = 'ds_start';
  const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'];
  const memo = {};
  if (consent() === 'yes') {
    try { Object.assign(memo, JSON.parse(sessionStorage.getItem(KEY) || '{}')); } catch {}
  }
  if (UTM.some((k) => q.get(k))) for (const k of UTM) memo[k] = q.get(k) ? q.get(k).slice(0, 100) : undefined;
  if (q.get('fbclid')) { memo.fbclid = q.get('fbclid').slice(0, 500); memo.fbclidAt = Date.now(); }
  const keep = () => { if (consent() === 'yes') try { sessionStorage.setItem(KEY, JSON.stringify(memo)); } catch {} };
  const forget = () => { try { sessionStorage.removeItem(KEY); } catch {} };
  keep();
  const tags = () => Object.fromEntries(UTM.filter((k) => memo[k]).map((k) => [k, memo[k]]));

  // Meta pixel.
  let pixel = false;
  let revoked = false;
  const fb = (...a) => { if (pixel && !revoked && window.fbq) window.fbq(...a); };
  const back = q.get('checkout');
  const view = back === 'success' ? 'done' : 'offer';
  let purchase = view === 'done' ? q.get('eid') : null;
  const firePurchase = () => {
    if (!purchase || !pixel || revoked) return;
    const plan = C.plans[q.get('plan')] ? q.get('plan') : null;
    fb('track', 'Purchase', plan ? { value: C.plans[plan].value, currency: 'USD', content_name: plan, content_type: 'product' } : { currency: 'USD' }, { eventID: purchase });
    gaEvent('purchase', { transaction_id: purchase, currency: 'USD', ...(plan ? { value: C.plans[plan].value, items: [gaItem(plan)] } : {}) });
    purchase = null;
    const u = new URLSearchParams(location.search);
    u.delete('eid');
    history.replaceState(null, '', location.pathname + '?' + u + location.hash);
  };
  const startPixel = () => {
    if (adConsent() !== 'yes') return;
    if (pixel) {
      if (revoked) { revoked = false; window.fbq && window.fbq('consent', 'grant'); }
      return;
    }
    pixel = true;
    !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
    window.fbq('set', 'autoConfig', false, C.pixel);
    window.fbq('init', C.pixel);
    fb('track', 'PageView');
    if (view === 'offer') fb('track', 'ViewContent', { content_name: C.arm, content_type: 'product' });
  };
  const stopPixel = () => {
    if (pixel && !revoked && window.fbq) window.fbq('consent', 'revoke');
    revoked = pixel;
    const host = location.hostname;
    for (const name of ['_fbp', '_fbc'])
      for (const d of ['', host, '.' + host.replace(/^www\\./, '')])
        document.cookie = name + '=; Max-Age=0; path=/' + (d ? '; domain=' + d : '');
  };

  // Google Analytics 4, with Google signals and ad personalization off. A return from Stripe keeps the
  // ad's session: the stripe.com referrer is ignored.
  let ga = false;
  let gaOff = false;
  const gaIds = {};
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  const gaItem = (plan) => ({ item_id: plan, item_name: C.plans[plan].name, price: C.plans[plan].value, quantity: 1 });
  const gaEvent = (name, params) => {
    if (ga && !gaOff) gtag('event', name, { arm: C.arm, ...(memo.utm_content ? { ad: memo.utm_content } : {}), ...params });
  };
  const gaGet = (field, key) => new Promise((done) => {
    const t = setTimeout(done, 800);
    gtag('get', C.ga, field, (v) => { if (v) gaIds[key] = String(v); clearTimeout(t); done(); });
  });
  const startGa = () => {
    if (adConsent() !== 'yes') return;
    if (ga) {
      if (gaOff) { gaOff = false; window['ga-disable-' + C.ga] = false; gtag('consent', 'update', { analytics_storage: 'granted' }); }
      return;
    }
    ga = true;
    gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    gtag('js', new Date());
    gtag('config', C.ga, { allow_google_signals: false, allow_ad_personalization_signals: false, ...(back ? { ignore_referrer: true } : {}) });
    gaGet('client_id', 'cid');
    gaGet('session_id', 'sid');
    const s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + C.ga;
    document.head.appendChild(s);
    if (view === 'offer') gaEvent('view_item', { currency: 'USD', value: C.plans[C.pick].value, items: [gaItem(C.pick)] });
  };
  const stopGa = () => {
    if (ga && !gaOff) { window['ga-disable-' + C.ga] = true; gtag('consent', 'update', { analytics_storage: 'denied' }); }
    gaOff = ga;
    const host = location.hostname;
    for (const name of ['_ga', '_ga_' + C.ga.slice(2)])
      for (const d of ['', host, '.' + host.replace(/^www\\./, '')])
        document.cookie = name + '=; Max-Age=0; path=/' + (d ? '; domain=' + d : '');
  };
  const startAds = () => { startPixel(); startGa(); firePurchase(); };

  addEventListener('ds-consent', (e) => {
    if (e.detail === 'yes') { keep(); startAds(); } else { forget(); stopPixel(); stopGa(); }
  });

  // After payment.
  if (view === 'done') {
    $('[data-view="offer"]').hidden = true;
    $('[data-view="done"]').hidden = false;
    const email = memo.email;
    if (email) $('[data-done-email]').textContent = email;
    const what = {
      lifetime: 'Lifetime: paid once, and it never renews.',
      year: 'Your first year is $19.99, then $39.99 a year. Cancel anytime in the app.',
      month: 'Your first month is $4.49, then $8.99 a month. Cancel anytime in the app.',
    }[q.get('plan')];
    if (what) $('[data-done-plan]').textContent = what;
    document.title = "You're in · Dinner Shelf";
    startAds();
    return;
  }

  if (back === 'cancel') {
    $('[data-cancelled]').hidden = false;
    q.delete('checkout');
    history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
  }

  const form = $('[data-form]');
  const err = $('[data-err]');
  const go = $('[data-go]');
  const goLabel = go.querySelector('span');
  if (memo.email) form.email.value = memo.email;

  // Plans: one picked at a time; a sold-out lifetime can't be picked.
  const rows = $$('.plan');
  let soldOut = false;
  const picked = () => (document.querySelector('input[name="plan"]:checked') || document.querySelector('input[type="hidden"][name="plan"]'))?.value || null;
  const paint = () => {
    for (const r of rows) r.classList.toggle('is-on', r.querySelector('input').checked);
    const p = picked();
    if (p) $('[data-today]').textContent = C.plans[p].today;
  };
  for (const r of rows) r.querySelector('input').addEventListener('change', paint);
  // The last-chance button scrolls back up and puts the cursor in the email field.
  $('[data-to-form]')?.addEventListener('click', () => setTimeout(() => form.email.focus({ preventScroll: true }), 450));

  const ends = (iso) => {
    try { return 'Ends ' + new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' }).format(new Date(iso)); } catch { return null; }
  };
  const close = () => {
    $('[data-open]').hidden = true;
    $('[data-closed]').hidden = false;
    for (const el of $$('[data-offer-only]')) el.hidden = true;
  };
  const sellOut = () => {
    soldOut = true;
    const row = $('.plan[data-plan="lifetime"]');
    if (!row) return;
    const input = row.querySelector('input');
    input.disabled = true;
    row.classList.add('is-off');
    row.querySelector('[data-seats]').textContent = 'Founding seats are gone';
    if (input.checked) {
      input.checked = false;
      const next = document.querySelector('input[name="plan"]:not(:disabled)');
      if (next) next.checked = true;
    }
    paint();
  };
  const status = (s) => {
    if (!s || typeof s !== 'object') return;
    if (s.open === false) return close();
    if (s.endsAt) { const t = ends(s.endsAt); if (t) $('[data-ends]').textContent = t; }
    const left = Number(s.lifetimeLeft);
    const seats = Number(s.lifetimeSeats) || C.seats;
    const el = $('[data-seats]');
    if (Number.isFinite(left) && s.lifetimeLeft !== null) {
      if (left <= 0) sellOut();
      else if (el) el.textContent = left.toLocaleString('en-US') + ' of ' + seats.toLocaleString('en-US') + ' left';
    }
  };
  if (Date.now() >= Date.parse(C.endsAt)) close();
  const ctl = 'AbortController' in window ? new AbortController() : null;
  const timer = setTimeout(() => ctl && ctl.abort(), 6000);
  fetch('/offer/status', { cache: 'no-store', signal: ctl && ctl.signal })
    .then((r) => (r.ok ? r.json() : null))
    .then(status)
    .catch(() => {})
    .finally(() => clearTimeout(timer));

  // Errors, each in plain words next to the field.
  const show = (html, field) => {
    err.innerHTML = html;
    err.hidden = false;
    form.email.setAttribute('aria-invalid', field ? 'true' : 'false');
    if (field) form.email.focus();
    // A long message can push the button under the storage notice on a phone: bring it back up.
    requestAnimationFrame(() => {
      const bar = document.getElementById('consent');
      const limit = (bar && !bar.hidden ? bar.getBoundingClientRect().top : innerHeight) - 12;
      const over = go.getBoundingClientRect().bottom - limit;
      if (over > 0) scrollBy({ top: over, behavior: 'smooth' });
    });
  };
  const clear = () => { err.hidden = true; form.email.removeAttribute('aria-invalid'); };
  form.email.addEventListener('input', () => form.email.getAttribute('aria-invalid') === 'true' && clear());
  const MESSAGES = {
    invalid_email: ['That email doesn\\u2019t look complete. Check it and try again, for example name@example.com.', true],
    invalid_plan: ['Choose a plan above, then continue.', false],
    sold_out: ['The last founding lifetime seat just went, so nothing was charged. Pick another plan above and continue.', false],
    already_premium: ['This email already has Premium, so there\\u2019s nothing to pay. <a href="/go/ios?p=start_premium">Get the app</a> and sign in with it. Questions: <a href="mailto:' + C.support + '">' + C.support + '</a>.', false],
    not_new: ['The founding price is for new members, and this email has paid for Premium before. Sign in to the app with it to subscribe again, or write to <a href="mailto:' + C.support + '">' + C.support + '</a>.', false],
    unavailable: ['Checkout is unavailable for a moment. Nothing was charged. Try again shortly.', false],
    rate_limited: ['Too many tries in a row. Wait a minute, then try again.', false],
    network: ['No connection. Check your signal and try again.', false],
  };
  const busy = (on) => {
    go.disabled = on;
    goLabel.textContent = on ? 'Opening secure checkout\\u2026' : 'Continue to secure checkout';
  };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (crypto.getRandomValues(new Uint8Array(1))[0] & 15); return (c === 'x' ? r : (r & 3) | 8).toString(16); }));
  const cookie = (name) => (document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)')) || [])[1];

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clear();
    const email = form.email.value.trim();
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) return show(MESSAGES.invalid_email[0], true);
    const plan = picked();
    if (!plan || (plan === 'lifetime' && soldOut)) return show(MESSAGES.invalid_plan[0], false);
    const c = adConsent();
    const event_id = uuid();
    const body = { email, plan, arm: C.arm, ...tags(), event_id, consent: c === 'yes' };
    if (c === 'yes') {
      const fbp = cookie('_fbp');
      const fbc = cookie('_fbc') || (memo.fbclid ? 'fb.1.' + (memo.fbclidAt || Date.now()) + '.' + memo.fbclid : undefined);
      if (fbp) body.fbp = fbp;
      if (fbc) body.fbc = fbc;
    }
    memo.email = email;
    keep();
    busy(true);
    window.dsSend && window.dsSend('start_checkout', { arm: C.arm, plan, ...tags() });
    fb('track', 'InitiateCheckout', { value: C.plans[plan].value, currency: 'USD', content_name: plan, content_type: 'product', num_items: 1 }, { eventID: event_id });
    gaEvent('begin_checkout', { currency: 'USD', value: C.plans[plan].value, items: [gaItem(plan)] });
    if (c === 'yes' && ga && !gaOff) {
      if (!gaIds.cid) await gaGet('client_id', 'cid');
      if (gaIds.cid) body.ga_cid = gaIds.cid;
      if (gaIds.sid) body.ga_sid = gaIds.sid;
    }
    try {
      const res = await fetch('/checkout/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (data && data.ok && data.url) {
        location.href = data.url;
        return;
      }
      const code = data && data.error;
      if (code === 'offer_closed') { busy(false); return close(); }
      if (code === 'sold_out') sellOut();
      const m = MESSAGES[code];
      if (m) show(m[0], m[1]);
      else show(String((data && data.message) || 'Checkout didn\\u2019t open. Try again in a moment.').replace(/[<>&]/g, ''), false);
    } catch {
      show(MESSAGES.network[0], false);
    }
    busy(false);
  });

  window.dsSend && window.dsSend('start_view', { arm: C.arm, ...tags() });
  startAds();
})();
</script>
</body>
</html>
`;
}

const shell = fromShell();
for (const arm of Object.keys(ARMS)) {
  const out = path.join(web, 'public', 'start', arm, 'index.html');
  mkdirSync(path.dirname(out), { recursive: true });
  const html = page(arm, shell);
  if (/—/.test(html)) throw new Error(`${arm}: em dash in the page`);
  if (/no-fluff/i.test(html)) throw new Error(`${arm}: banned phrase`);
  writeFileSync(out, html);
  console.log(`public/start/${arm}/index.html`);
}
