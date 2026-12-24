// node preview.mjs <language>…: the App Preview of each language, to Apple's settings: 1920 × 886, or with KIND=iphone 886 × 1920.
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const phone = process.env.KIND === 'iphone';
const out = phone ? 'out-iphone' : 'out';
const ff = (...a) => execFileSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-y', ...a], { stdio: 'inherit' });
fs.mkdirSync('public/film', { recursive: true });
for (const lang of process.argv.slice(2))
  // The simulator records only frames that change; an even 30 a second is easier to cut.
  ff('-i', `raw/${lang}/tour.mov`, '-vf', `fps=30,scale=${phone ? '800:1740' : '1426:1002'},format=yuv420p`, '-c:v', 'libx264', '-crf', '12', '-g', '15', `public/film/${lang}.mp4`);
const serveUrl = await bundle({ entryPoint: path.resolve('src/index.ts') });
for (const lang of process.argv.slice(2)) {
  const { motion: m, tags, kcal = 'kcal' } = JSON.parse(fs.readFileSync(`strings/${lang}.json`, 'utf8'));
  // The tour begins a moment after the recording, never quite the same: its first big change is the recipe opening.
  const seen = spawnSync('ffmpeg', ['-nostdin', '-i', `public/film/${lang}.mp4`, '-vf', "scale=320:-1,select='gt(scene,0.08)',showinfo", '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const start = Number(/pts_time:([\d.]+)/.exec(seen)?.[1]);
  if (!(start > 1 && start < 7)) throw new Error(`${lang}: the tour's start was not found (${start})`);
  console.log(lang, 'tour starts at', start);
  const inputProps = { lang, m, tags, kcal, start };
  const composition = await selectComposition({ serveUrl, id: phone ? 'preview-iphone' : 'preview', inputProps });
  fs.mkdirSync(`${out}/${lang}`, { recursive: true });
  await renderMedia({ serveUrl, composition, inputProps, codec: 'h264', crf: 10, muted: true, concurrency: 6, outputLocation: `raw/${lang}/cut.mp4` });
  ff('-i', `raw/${lang}/cut.mp4`, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-shortest', '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.0',
    '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-b:v', '11M', '-minrate', '10M', '-maxrate', '12M', '-bufsize', '12M', '-r', '30',
    '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', `${out}/${lang}/preview.mp4`);
}
