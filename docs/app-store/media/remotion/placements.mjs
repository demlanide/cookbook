// node placements.mjs <language>…: the App Store's product page header (header.png) and search results picture (search.jpg), into out-iphone/<language>/.
import { bundle } from '@remotion/bundler';
import { openBrowser, renderStill, selectComposition } from '@remotion/renderer';
import fs from 'node:fs';
import path from 'node:path';

const serveUrl = await bundle({ entryPoint: path.resolve('src/index.ts') });
const browser = await openBrowser('chrome');
const jobs = process.argv.slice(2).flatMap((lang) => ['header', 'search'].map((id) => ({ lang, id })));
const worker = async () => {
  for (let job; (job = jobs.shift()); ) {
    const { shots: words, tags, kcal = 'kcal' } = JSON.parse(fs.readFileSync(`strings/${job.lang}.json`, 'utf8'));
    const inputProps = { lang: job.lang, words, tags, kcal };
    fs.mkdirSync(`out-iphone/${job.lang}`, { recursive: true });
    const composition = await selectComposition({ serveUrl, id: job.id, inputProps, puppeteerInstance: browser });
    // Apple takes the header only as PNG.
    const png = job.id === 'header';
    await renderStill({ serveUrl, composition, inputProps, puppeteerInstance: browser, imageFormat: png ? 'png' : 'jpeg', ...(png ? {} : { jpegQuality: 93 }), output: `out-iphone/${job.lang}/${job.id}.${png ? 'png' : 'jpg'}` });
  }
};
await Promise.all([1, 2, 3, 4].map(worker));
await browser.close({ silent: true });
