/**
 * The app's texts, for translation.
 *   node scripts/i18n.mjs            what's not wrapped in t() yet, what the catalogs miss or have extra
 *   node scripts/i18n.mjs --unwrapped [path…]   only texts not wrapped yet, in those files
 *   node scripts/i18n.mjs --keys     every English text as JSON: { "text": "text" | "plural" }
 *   node scripts/i18n.mjs --build    the files made from the catalogs: share sheet, permissions, widget names
 * Exits 1 when there's something to fix.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const mode = args.find((a) => a.startsWith('--'));
const only = args.filter((a) => !a.startsWith('--')).map((a) => path.resolve(a));

const files = fs
  .readdirSync(path.join(app, 'src'), { recursive: true })
  .map((f) => path.join(app, 'src', f))
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.includes('/i18n/'))
  .filter((f) => !only.length || only.some((o) => f === o || f.startsWith(o + '/')));

/** Props whose text people see or hear. */
const PROPS =
  /^(title|label|note|name|placeholder|text|message|badge|hint|eyebrow|action|cta|sub|subtitle|per|body|detail|a11y|caption|empty|heading|accessibilityLabel|accessibilityHint|\w+Label|\w+Title|\w+Note|\w+Text)$/;
/** Names and symbols that are the same in every language. */
const SAME =
  /^(Dinner Shelf|TikTok|Instagram|YouTube|Pinterest|Stripe|Apple|Google|Google Play|Open Food Facts|NEDA|NEDIC|OK|you@example\.com|dinnershelf\.com\/[\w-]+|longpress|\w+_\d{3}\w+)$/;
/** Not read by people: errors that lib/api.ts throws and its callers word themselves, and the route files' names. */
const UNSEEN = [
  [/lib\/api\.ts$/, /./],
  [/_layout\.tsx$/, /^"[a-z()[\]/-]+"$/],
  // English only stands in while a running timer was started by an older version of the app.
  [/widgets\/cook-timer-activity\.tsx$/, /^`/],
];
const unseen = (line) => {
  const [where, text] = [line.slice(0, line.indexOf('  ')), line.slice(line.indexOf('  ') + 2)];
  return UNSEEN.some(([file, shape]) => file.test(where.replace(/:\d+$/, '')) && shape.test(text));
};
const looksEnglish = (s) =>
  /\p{L}{2,}/u.test(s) && !SAME.test(s.trim()) && !/^(#|https?:|\/|[a-z]+(-[a-z]+)+$)/.test(s.trim());

const keys = new Map();
/** Where each text is used, for translators. */
const used = new Map();
const shareKeys = new Set();
const add = (text, kind, where) => {
  if (keys.has(text) && keys.get(text) !== kind) clashes.push(`${where}  ${text}`);
  keys.set(text, kind);
  used.set(text, [...(used.get(text) ?? []), where].slice(0, 3));
};
const clashes = [];
const unwrapped = [];
const dynamic = [];

for (const file of files) {
  const src = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const where = (n) => `${path.relative(app, file)}:${src.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
  const isT = (n) => ts.isCallExpression(n) && ts.isIdentifier(n.expression) && ['t', 'tn'].includes(n.expression.text);

  /** Literal texts an expression can turn into, not looking inside t() or other calls. */
  const flag = (n) => {
    if (!n || isT(n)) return;
    if (ts.isStringLiteralLike(n)) {
      if (looksEnglish(n.text)) unwrapped.push(`${where(n)}  ${JSON.stringify(n.text)}`);
    } else if (ts.isTemplateExpression(n)) {
      if ([n.head.text, ...n.templateSpans.map((s) => s.literal.text)].some((x) => looksEnglish(x)))
        unwrapped.push(`${where(n)}  ${n.getText().slice(0, 100)}`);
    } else if (ts.isConditionalExpression(n)) {
      flag(n.whenTrue);
      flag(n.whenFalse);
    } else if (ts.isBinaryExpression(n)) {
      if (/^(\?\?|\|\||&&|\+)$/.test(n.operatorToken.getText())) {
        flag(n.left);
        flag(n.right);
      }
    } else if (ts.isParenthesizedExpression(n) || ts.isJsxExpression(n)) flag(n.expression);
  };

  const visit = (n) => {
    if (isT(n)) {
      const plural = n.expression.text === 'tn';
      const text = n.arguments[plural ? 2 : 0];
      if (text && ts.isStringLiteralLike(text)) add(text.text, plural ? 'plural' : 'text', where(text));
      else dynamic.push(`${where(n)}  ${n.getText().slice(0, 90)}`);
    }
    if (ts.isJsxText(n) && looksEnglish(n.text)) unwrapped.push(`${where(n)}  ${n.text.trim().replace(/\s+/g, ' ')}`);
    if (ts.isJsxExpression(n) && !ts.isJsxAttribute(n.parent)) flag(n);
    if (ts.isJsxAttribute(n) && PROPS.test(n.name.getText())) flag(n.initializer);
    if (ts.isPropertyAssignment(n) && PROPS.test(n.name.getText())) flag(n.initializer);
    if (ts.isCallExpression(n) && /^Alert\.(alert|prompt)$/.test(n.expression.getText())) n.arguments.forEach(flag);
    // Thrown and logged, never shown: lib/api.ts and friends turn these into texts of their own.
    if (ts.isNewExpression(n) && /^SignInError$|^BillingError$/.test(n.expression.getText())) n.arguments?.forEach(flag);
    ts.forEachChild(n, visit);
  };
  visit(src);
}

unwrapped.splice(0, unwrapped.length, ...unwrapped.filter((x) => !unseen(x)));

// Texts that reach t() through a variable: labels from the shared package, messages from the server.
const listed = JSON.parse(fs.readFileSync(path.join(app, 'src/i18n/other-texts.json'), 'utf8'));
for (const [name, group] of Object.entries(listed)) for (const text of group) add(text, 'text', name);

// The share sheet is Swift: t("…") and tn(n, "…", "…").
const share = path.join(app, 'targets/share');
for (const f of fs.readdirSync(share).filter((x) => x.startsWith('Share') && x.endsWith('.swift'))) {
  const code = fs.readFileSync(path.join(share, f), 'utf8');
  const text = String.raw`"((?:[^"\\]|\\.)*)"`;
  for (const m of code.matchAll(new RegExp(String.raw`\bt\(\s*${text}`, 'g'))) {
    add(m[1], 'text', `share sheet, ${f}`);
    shareKeys.add(m[1]);
  }
  for (const m of code.matchAll(new RegExp(String.raw`\btn\(\s*[\w.]+,\s*${text},\s*${text}`, 'g'))) {
    add(m[2], 'plural', `share sheet, ${f}`);
    shareKeys.add(m[2]);
  }
}
if (clashes.length) {
  console.error(`Used both with t() and tn():\n${clashes.join('\n')}`);
  process.exit(1);
}

const locales = path.join(app, 'src/i18n/locales');
const read = (f) => JSON.parse(fs.readFileSync(path.join(locales, f), 'utf8'));
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

/** What iOS reads before the app runs can't come from the bundle: it's written into native files. */
function build() {
  const [camera, photos] = listed['native: permissions'];
  const strings = {};
  for (const f of ['en.json', ...fs.readdirSync(locales).sort()]) {
    const lang = f.replace('.json', '');
    const c = lang === 'en' ? {} : read(f);
    if (lang !== 'en') strings[lang] = Object.fromEntries([...shareKeys].filter((k) => c[k]).map((k) => [k, c[k]]));
    const ios = {
      NSCameraUsageDescription: c[camera] ?? camera,
      NSPhotoLibraryUsageDescription: c[photos] ?? photos,
    };
    write(path.join(app, 'assets/native-texts', f), JSON.stringify({ ios }, null, 2) + '\n');
    const name = c['Save to Dinner Shelf'] ?? 'Save to Dinner Shelf';
    write(
      path.join(share, 'assets', `${lang}.lproj`, 'InfoPlist.strings'),
      `CFBundleDisplayName = ${JSON.stringify(name)};\n`,
    );
  }
  write(path.join(share, 'assets/strings.json'), JSON.stringify(strings) + '\n');
  console.log(`Built for ${Object.keys(strings).length} languages, ${shareKeys.size} share sheet texts`);
}

const print = (title, list) => list.length && console.log(`\n${title} (${list.length})\n${list.join('\n')}`);

if (mode === '--build') {
  build();
} else if (mode === '--used') {
  console.log(
    JSON.stringify(
      [...keys].map(([text, kind]) => ({ text, kind, used: used.get(text) })),
      null,
      1,
    ),
  );
} else if (mode === '--keys') {
  console.log(JSON.stringify(Object.fromEntries(keys), null, 1));
} else if (mode === '--unwrapped') {
  print('Not wrapped in t()', unwrapped);
  print('t() of a variable: its texts belong in src/i18n/other-texts.json', dynamic);
} else {
  let bad = unwrapped.length;
  print('Not wrapped in t()', unwrapped);
  for (const f of fs.readdirSync(path.join(app, 'src/i18n/locales')).sort()) {
    const catalog = JSON.parse(fs.readFileSync(path.join(app, 'src/i18n/locales', f), 'utf8'));
    const missing = [...keys.keys()].filter((k) => !(k in catalog));
    const extra = Object.keys(catalog).filter((k) => !keys.has(k));
    // A translation must keep every {value} and as many *stars*, and give every plural form.
    const forms = { ja: 1, ko: 1, 'zh-Hans': 1, 'zh-Hant': 1, ru: 3, uk: 3, pl: 3, cs: 3 }[f.replace('.json', '')] ?? 2;
    const marks = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join() + (s.match(/\*/g) ?? []).length;
    const broken = [...keys].filter(([k, kind]) => {
      const v = catalog[k];
      if (v === undefined) return false;
      if (kind === 'plural')
        return (
          !Array.isArray(v) ||
          v.length !== forms ||
          v.some((x) => !x || (marks(x) !== marks(k) && marks(`{n}${x}`) !== marks(k)))
        );
      return typeof v !== 'string' || !v || marks(v) !== marks(k);
    });
    if (broken.length)
      console.log(`${f}: broken\n${broken.map(([k]) => `  ${k}\n    ${JSON.stringify(catalog[k])}`).join('\n')}`);
    bad += missing.length + extra.length + broken.length;
    if (missing.length || extra.length) console.log(`${f}: ${missing.length} missing, ${extra.length} no longer used`);
  }
  console.log(`\n${keys.size} texts`);
  process.exit(bad ? 1 : 0);
}
