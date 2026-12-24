// node frames.mjs <language>…: ten moments of each language's video on one sheet per language, to see that its words fit, into frames/.
// Without a recording of that language the English one stands in.
import { bundle } from '@remotion/bundler';
import { openBrowser, renderStill, selectComposition } from '@remotion/renderer';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const phone = process.env.KIND === 'iphone';
const AT = [54, 110, 178, 245, 325, 376, 414, 458, 500, 590];
const langs = process.argv.slice(2);
for (const l of langs) if (!fs.existsSync(`public/film/${l}.mp4`)) fs.copyFileSync('public/film/en.mp4', `public/film/${l}.mp4`);
const serveUrl = await bundle({ entryPoint: path.resolve('src/index.ts') });
const puppeteerInstance = await openBrowser('chrome');
const jobs = langs.flatMap((lang) => AT.map((frame, i) => ({ lang, frame, i })));
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let j; (j = jobs.shift()); ) {
    const { motion: m, tags, kcal = 'kcal' } = JSON.parse(fs.readFileSync(`strings/${j.lang}.json`, 'utf8'));
    const inputProps = { lang: j.lang, m, tags, kcal, start: 2.6 };
    const composition = await selectComposition({ serveUrl, id: phone ? 'preview-iphone' : 'preview', inputProps, puppeteerInstance });
    fs.mkdirSync(`frames/${j.lang}`, { recursive: true });
    await renderStill({ serveUrl, composition, inputProps, puppeteerInstance, frame: j.frame, scale: 0.25, imageFormat: 'jpeg', output: `frames/${j.lang}/${j.i}.jpg` });
  }
}));
await puppeteerInstance.close({ silent: true });
for (const l of langs) execFileSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-y', '-i', `frames/${l}/%d.jpg`, '-vf', 'tile=10x1:padding=4', '-frames:v', '1', `frames/${l}.jpg`]);
