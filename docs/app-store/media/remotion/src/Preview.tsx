import React from 'react';
import { AbsoluteFill, Easing, OffthreadVideo, Sequence, interpolate, interpolateColors, staticFile, useCurrentFrame } from 'remotion';
import { PlateCard, VideoCard } from './Cards';
import { Device } from './Device';
import { C, LOOKS } from './looks';
import { Headline, Sub } from './type';

export const FPS = 30;
// Seconds after the tour's first move (the recipe opening), how long the scene stays, and its words.
// The tour (lib/tour.tsx in demo.patch) goes the same way in every language.
const SCENES = [
  { from: 1.3, last: 3.9, shot: 2, look: 2 },
  { from: 7.1, last: 3.3, shot: 3, look: 3 },
  { from: 11.2, last: 3.0, shot: 4, look: 4 },
  { from: 15.0, last: 4.3, shot: 6, look: 6 },
  { from: 21.1, last: 2.5, shot: 7, look: 7 },
  { from: 24.4, last: 2.9, shot: 8, look: 8 },
];
const END = { last: 3.4, shot: 10, look: 2 };
const FADE = 9;
const starts = SCENES.map((_, i) => SCENES.slice(0, i).reduce((n, s) => n + Math.round(s.last * FPS), 0));
const endAt = SCENES.reduce((n, s) => n + Math.round(s.last * FPS), 0);
export const PREVIEW_FRAMES = endAt + Math.round(END.last * FPS);

const ease = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.22, 1, 0.36, 1) } as const;

const Words: React.FC<{ lang: string; words: [string, string]; look: number; frames: number; still?: boolean }> = ({ lang, words, look, frames, still }) => {
  const f = useCurrentFrame();
  const L = LOOKS[look - 1];
  const on = still ? 1 : interpolate(f, [3, 20], [0, 1], ease);
  const off = frames ? interpolate(f, [frames - 6, frames], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 1;
  return (
    <div style={{ position: 'absolute', left: 76, width: 600, top: 0, bottom: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 24, opacity: on * off, transform: `translateY(${(1 - on) * 26}px)` }}>
      <Headline lang={lang} text={words[0]} width={600} height={440} max={92} color={L.ink} accent={L.accent} />
      <Sub lang={lang} text={words[1]} color={L.sub} size={32} />
    </div>
  );
};

export const Preview: React.FC<{ lang: string; words: [string, string][]; kcal: string; start: number }> = ({ lang, words, kcal, start }) => {
  const f = useCurrentFrame();
  const at = [...starts, endAt];
  const looks = [...SCENES.map((s) => s.look), END.look];
  const k = at.filter((a) => a <= f).length - 1;
  const bg = interpolateColors(f, [at[k], at[k] + FADE], [LOOKS[looks[Math.max(0, k - 1)] - 1].bg, LOOKS[looks[k] - 1].bg]);
  const film = staticFile(`film/${lang}.mp4`);
  // What each of the first two scenes begins with stands in front, then makes way for what the app made of it.
  const leave = (from: number) => interpolate(f, [from + 44, from + 62], [0, 1], { ...ease, easing: Easing.in(Easing.cubic) });
  const out = (from: number, tilt: number): React.CSSProperties => {
    const k = leave(from);
    const on = from ? interpolate(f, [from, from + 16], [0, 1], ease) : 1;
    return { transform: `translateY(${(1 - on) * 60 + k * 820}px) rotate(${tilt - k * 6}deg)`, opacity: on };
  };
  const fold = interpolate(f, [endAt + 6, endAt + 34], [0, 1], ease);
  return (
    <AbsoluteFill style={{ background: bg, overflow: 'hidden' }}>
      <Device open width={1130} style={{ left: 740, top: 33 }}>
        {SCENES.map((s, i) => {
          const frames = Math.round(s.last * FPS) + FADE;
          return (
            <Sequence key={i} from={starts[i]} durationInFrames={frames} layout="none">
              <Fade on={i > 0}>
                <OffthreadVideo muted src={film} trimBefore={Math.round((start + s.from) * FPS)} style={{ position: 'absolute', width: '100%', height: '100%' }} />
              </Fade>
            </Sequence>
          );
        })}
        <Sequence from={endAt} layout="none">
          <Fade on>
            <img src={staticFile(`cap/${lang}/cook.png`)} style={{ position: 'absolute', width: '100%', height: '100%' }} />
          </Fade>
        </Sequence>
      </Device>
      {f < 64 && <VideoCard width={410} played={0.2 + f / 160} style={{ left: 800, top: 88, ...out(0, -4) }} />}
      {f >= starts[1] && f < starts[1] + 64 && <PlateCard width={500} lang={lang} kcal={kcal} style={{ left: 770, top: 120, ...out(starts[1], -4) }} />}
      {f >= endAt && <Device src={staticFile(`cap/${lang}/c-groceries.png`)} width={470} style={{ left: 700, top: 886 - fold * 790 }} />}
      {SCENES.map((s, i) => (
        <Sequence key={i} from={starts[i]} durationInFrames={Math.round(s.last * FPS)} layout="none">
          <Words lang={lang} words={words[s.shot - 1]} look={s.look} frames={Math.round(s.last * FPS)} still={i === 0} />
        </Sequence>
      ))}
      <Sequence from={endAt} layout="none">
        <Words lang={lang} words={words[END.shot - 1]} look={END.look} frames={0} />
      </Sequence>
    </AbsoluteFill>
  );
};

const Fade: React.FC<{ on: boolean; children: React.ReactNode }> = ({ on, children }) => {
  const f = useCurrentFrame();
  return <AbsoluteFill style={{ opacity: on ? interpolate(f, [0, FADE], [0, 1], { extrapolateRight: 'clamp' }) : 1, background: C.white }}>{children}</AbsoluteFill>;
};
