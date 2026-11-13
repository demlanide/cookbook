import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { config } from '../config';

import { youtubeInfo } from './youtube';

const run = promisify(execFile);

export type PostInfo = {
  caption: string;
  title: string | null;
  author: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  /** Full post address after short links (vm.tiktok.com, youtu.be) are resolved. */
  canonicalUrl?: string | null;
  /** Views and posting date, shown on Discover ("2.4M views", "post of Oct 12"). */
  viewCount?: number | null;
  postedAt?: string | null;
};

export class MediaError extends Error {
  constructor(
    message: string,
    readonly kind: 'private' | 'not_found' | 'unsupported' | 'too_long' | 'failed',
    /** The site turned our server away ("confirm you're not a bot"): the post is fine, we can't fetch it. */
    readonly blocked = false,
  ) {
    super(message);
  }
}

/** Common yt-dlp flags: no config files, no playlists, quiet. `--` stops option parsing before the URL. */
const YTDLP_BASE = ['--ignore-config', '--no-playlist', '--no-warnings', '--quiet', '--socket-timeout', '15'];

/** Caption, author and thumbnail of a TikTok / Instagram / YouTube post, without downloading the video. */
export async function getPostInfo(url: URL): Promise<PostInfo> {
  // YouTube: its Data API first, which servers can reach; yt-dlp when there's no key or no answer.
  if (/(^|\.)(youtube\.com|youtu\.be)$/.test(url.hostname)) {
    const yt = await youtubeInfo(url);
    if (yt === 'not_found') throw new MediaError('YouTube has no such video', 'not_found');
    if (yt) return yt;
  }
  const { stdout } = await ytDlp([...YTDLP_BASE, '--dump-single-json', '--skip-download', '--', url.href], 30_000);
  const info = JSON.parse(stdout) as Record<string, unknown>;
  const str = (k: string) => (typeof info[k] === 'string' && info[k] ? (info[k] as string) : null);
  const handle = pickHandle(url, str);
  return {
    caption: str('description') ?? '',
    title: str('title'),
    author: handle ? `@${handle}` : null,
    thumbnailUrl: str('thumbnail'),
    durationSeconds: typeof info.duration === 'number' ? info.duration : null,
    canonicalUrl: str('webpage_url'),
    viewCount: typeof info.view_count === 'number' ? info.view_count : null,
    postedAt: postedAt(info),
  };
}

/**
 * The @handle, never a numeric account id. yt-dlp puts it in different fields per site:
 * TikTok `uploader`, Instagram `channel`, YouTube `uploader_id` ("@name").
 */
function pickHandle(url: URL, str: (k: string) => string | null): string | null {
  const fromUrl = str('uploader_url')?.match(/\/@([\w.-]+)/)?.[1] ?? null;
  const host = url.hostname;
  const options = /tiktok/.test(host)
    ? [fromUrl, str('uploader')]
    : /instagram/.test(host)
      ? [str('channel'), str('uploader_id')]
      : [str('uploader_id'), fromUrl, str('channel')];
  for (const o of options) {
    const h = o?.replace(/^@/, '');
    if (h && /^[\w.-]{2,40}$/.test(h) && !/^\d+$/.test(h)) return h;
  }
  return null;
}

function postedAt(info: Record<string, unknown>): string | null {
  if (typeof info.timestamp === 'number') return new Date(info.timestamp * 1000).toISOString();
  const d = typeof info.upload_date === 'string' ? info.upload_date.match(/^(\d{4})(\d{2})(\d{2})$/) : null;
  return d ? `${d[1]}-${d[2]}-${d[3]}T12:00:00.000Z` : null;
}

export type VideoEvidence = {
  transcript: string;
  /** JPEG frames spread across the video, base64. */
  frames: string[];
};

/** Downloads the video, transcribes speech with Whisper and samples frames for on-screen text. */
export async function readVideo(url: URL, durationSeconds: number | null): Promise<VideoEvidence> {
  if (durationSeconds && durationSeconds > config.maxVideoSeconds) {
    throw new MediaError(`Video is ${Math.round(durationSeconds / 60)} min long`, 'too_long');
  }
  const dir = await mkdtemp(path.join(tmpdir(), 'dinnershelf-'));
  try {
    const video = path.join(dir, 'video.mp4');
    await ytDlp(
      [
        ...YTDLP_BASE,
        '-f',
        'b[height<=720][ext=mp4]/bv*[height<=720]+ba/b',
        '--merge-output-format',
        'mp4',
        '--max-filesize',
        '150M',
        '-o',
        video,
        '--',
        url.href,
      ],
      120_000,
    );

    const duration = durationSeconds ?? (await probeDuration(video));
    const [transcript, frames] = await Promise.all([transcribe(video, dir), sampleFrames(video, dir, duration)]);
    return { transcript, frames };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function transcribe(video: string, dir: string): Promise<string> {
  const wav = path.join(dir, 'audio.wav');
  await run('ffmpeg', ['-v', 'error', '-i', video, '-vn', '-ac', '1', '-ar', '16000', '-f', 'wav', wav], {
    timeout: 60_000,
  });
  const out = path.join(dir, 'transcript');
  await run(
    'whisper-cli',
    ['-m', config.whisperModel, '-l', 'auto', '-nt', '-np', '-otxt', '-of', out, '-t', '4', '-f', wav],
    { timeout: 180_000 },
  );
  return (await readFile(`${out}.txt`, 'utf8')).trim();
}

const FRAME_COUNT = 8;

async function sampleFrames(video: string, dir: string, duration: number): Promise<string[]> {
  // One frame at each of N evenly spaced points, skipping the very start and end.
  const times = Array.from({ length: FRAME_COUNT }, (_, i) => ((i + 0.5) * duration) / FRAME_COUNT);
  await Promise.all(
    times.map((t, i) =>
      run(
        'ffmpeg',
        [
          '-v',
          'error',
          '-ss',
          t.toFixed(2),
          '-i',
          video,
          '-frames:v',
          '1',
          '-vf',
          'scale=768:-2',
          '-q:v',
          '4',
          path.join(dir, `frame-${String(i).padStart(2, '0')}.jpg`),
        ],
        { timeout: 30_000 },
      ),
    ),
  );
  const files = (await readdir(dir)).filter((f) => f.startsWith('frame-')).sort();
  return Promise.all(files.map(async (f) => (await readFile(path.join(dir, f))).toString('base64')));
}

async function probeDuration(video: string): Promise<number> {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video]);
  const d = Number.parseFloat(stdout);
  return Number.isFinite(d) && d > 0 ? d : 30;
}

async function ytDlp(args: string[], timeout: number) {
  try {
    return await run('yt-dlp', args, { timeout, maxBuffer: 20 * 1024 * 1024 });
  } catch (err) {
    const stderr = String((err as { stderr?: string }).stderr ?? (err as Error).message);
    throw new MediaError(stderr, mediaErrorKind(stderr), isBlocked(stderr));
  }
}

export const isBlocked = (stderr: string) => /confirm you.?re not a bot/i.test(stderr);

/** What a yt-dlp failure means for the person who shared the link. */
export function mediaErrorKind(stderr: string): MediaError['kind'] {
  // YouTube turning a server away ("Sign in to confirm you're not a bot"): the video is public, try later.
  if (/confirm you.?re not a bot|rate.?limit|too many requests/i.test(stderr)) return 'failed';
  if (/private|login|log in|sign in|age.restricted|members.only|not available to you/i.test(stderr)) return 'private';
  // TikTok answers a deleted or region-locked post with "your IP address is blocked from accessing this
  // post"; Instagram with an empty media response. Either way the post can't be opened.
  if (
    /404|not found|removed|deleted|unavailable|does not exist|ip address is blocked|empty media response/i.test(stderr)
  )
    return 'not_found';
  if (/unsupported url/i.test(stderr)) return 'unsupported';
  if (/max-filesize|larger than max/i.test(stderr)) return 'too_long';
  return 'failed';
}
