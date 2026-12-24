// node stills.mjs <language>…: the ten store pictures of each language, into out/<language>/.
// KIND=iphone: for an ordinary iPhone, into out-iphone/<language>/.
import { bundle } from '@remotion/bundler';
import { renderStill, selectComposition, openBrowser } from '@remotion/renderer';
import fs from 'node:fs';
import path from 'node:path';

const phone = process.env.KIND === 'iphone';
const out = phone ? 'out-iphone' : 'out';
const only = process.env.ONLY && process.env.ONLY.split(',').map(Number);
const serveUrl = await bundle({ entryPoint: path.resolve('src/index.ts') });
const browser = await openBrowser('chrome');
const jobs = process.argv.slice(2).flatMap((lang) => {
  const { shots, iphone = {}, tags, kcal = 'kcal' } = JSON.parse(fs.readFileSync(`strings/${lang}.json`, 'utf8'));
  // A few pictures of the ordinary iPhone say something else: the Duo ones are about its two screens.
  const words = shots.map((w, i) => (phone && iphone[i + 1]) || w);
  fs.mkdirSync(`${out}/${lang}`, { recursive: true });
  return (only || words.map((_, i) => i + 1)).map((n) => ({ lang, n, words, tags, kcal }));
});
const worker = async () => {
  for (let job; (job = jobs.shift()); ) {
    const composition = await selectComposition({ serveUrl, id: phone ? 'shot-iphone' : 'shot', inputProps: job, puppeteerInstance: browser });
    await renderStill({
      serveUrl, composition, inputProps: job, puppeteerInstance: browser, imageFormat: 'jpeg', jpegQuality: 93,
      output: `${out}/${job.lang}/${String(job.n).padStart(2, '0')}.jpg`,
    });
  }
};
await Promise.all([1, 2, 3, 4].map(worker));
await browser.close({ silent: true });
