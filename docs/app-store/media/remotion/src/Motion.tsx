import React, { useLayoutEffect, useRef, useState } from 'react';
import { AbsoluteFill, Easing, Img, OffthreadVideo, Sequence, continueRender, delayRender, interpolate, random, spring, staticFile, useCurrentFrame } from 'remotion';
import { C } from './looks';
import { cjk, ready, sans, serif } from './type';

export type MotionWords = {
  saved: string; cooked: string; video: string[]; plate: string[]; ings: string[]; amounts: string[]; foods: string[];
  two: string[]; beats: string[]; end: string[];
};
export type P = { lang: string; m: MotionWords; tags: string[]; kcal: string; start: number };

export const FPS = 30;
const W = 1920;
const H = 886;
export const TAN = '#DDB597';
// Length of each scene; the next one wipes over its last frames.
const T = { hook: 62, video: 124, plate: 98, merge: 98, beat: 44, end: 92 };
export const OVER = 10;
const at = {
  hook: 0,
  video: T.hook,
  plate: T.hook + T.video,
  merge: T.hook + T.video + T.plate,
  beats: T.hook + T.video + T.plate + T.merge,
  end: T.hook + T.video + T.plate + T.merge + T.beat * 3,
};
export const MOTION_FRAMES = at.end + T.end;

export const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const OUT = Easing.bezier(0.16, 1, 0.3, 1);
export const IN = Easing.bezier(0.7, 0, 0.84, 0);
export const INOUT = Easing.bezier(0.83, 0, 0.17, 1);
export const go = (f: number, a: number, b: number, from: number, to: number, easing = OUT) => interpolate(f, [a, b], [from, to], { ...clamp, easing });
export const pop = (f: number, delay: number, damping = 13, stiffness = 210) => spring({ frame: f - delay, fps: FPS, config: { damping, stiffness, mass: 0.7 } });
export const cap = (lang: string, name: string) => staticFile(`cap/${lang}/${name}.png`);
export const photo = (name: string) => staticFile(`img/${name}.jpg`);
export const cover: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' };

/** One line, as large as fits, its words thrown up one after another from behind an edge. */
export const Line: React.FC<{ lang: string; text: string; size: number; width: number; delay?: number; color: string; italic?: boolean; step?: number; align?: 'left' | 'center' }> = ({
  lang, text, size, width, delay = 0, color, italic, step = 3, align = 'left',
}) => {
  const f = useCurrentFrame();
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(size);
  const [wait] = useState(() => delayRender('fit a line'));
  useLayoutEffect(() => {
    ready.then(() => {
      setFit(Math.min(size, (size * width) / Math.max(1, ref.current!.scrollWidth)));
      continueRender(wait);
    });
  }, []);
  return (
    <div style={{ width, display: 'flex', justifyContent: align === 'center' ? 'center' : 'flex-start' }}>
      <div ref={ref} style={{ whiteSpace: 'nowrap', fontFamily: serif(lang), fontSize: fit, lineHeight: 1.16, letterSpacing: '-0.015em', color, fontStyle: italic && !cjk(lang) ? 'italic' : 'normal', fontWeight: cjk(lang) ? 600 : 400 }}>
        {text.split(' ').map((word, i) => {
          const p = go(f, delay + i * step, delay + i * step + 13, 0, 1);
          return (
            <span key={i} style={{ display: 'inline-block', overflow: 'hidden', verticalAlign: 'bottom', padding: '0 .12em .08em', margin: '0 -.12em -.08em' }}>
              <span style={{ display: 'inline-block', transform: `translateY(${(1 - p) * 112}%) rotate(${(1 - p) * 9}deg)`, transformOrigin: '0 100%', whiteSpace: 'pre' }}>
                {word}{i < text.split(' ').length - 1 ? ' ' : ''}
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
};

export const Chip: React.FC<{ lang: string; a: string; b?: string; size?: number; bg?: string; style?: React.CSSProperties }> = ({ lang, a, b, size = 34, bg = C.white, style }) => (
  <div style={{ position: 'absolute', display: 'flex', gap: size * 0.45, background: bg, color: C.ink, borderRadius: 99, padding: `${size * 0.42}px ${size * 0.8}px`, fontFamily: sans(lang), fontWeight: 500, fontSize: size, whiteSpace: 'nowrap', boxShadow: '0 16px 36px rgba(30,14,6,.28)', ...style }}>
    <span>{a}</span>
    {b && <span style={{ color: C.clay }}>{b}</span>}
  </div>
);

/** The size at which a chip of these words is no wider than `room`: an ideograph takes a whole em, a letter about half. */
export const chipSize = (words: string, size: number, room: number) =>
  Math.min(size, room / ([...words].reduce((n, c) => n + (c > '\u2e80' ? 1 : 0.53), 0) + 2.05));

/** A video in a feed. */
export const Clip: React.FC<{ src: string; w: number; h: number; played: number; style?: React.CSSProperties; children?: React.ReactNode }> = ({ src, w, h, played, style, children }) => (
  <div style={{ position: 'absolute', width: w, height: h, borderRadius: w * 0.09, overflow: 'hidden', background: '#444', boxShadow: '0 40px 80px rgba(20,8,2,.38)', ...style }}>
    <Img src={photo(src)} style={cover} />
    <div style={{ ...cover, background: 'linear-gradient(180deg, rgba(0,0,0,.12), rgba(0,0,0,0) 35%, rgba(0,0,0,0) 62%, rgba(0,0,0,.5))' }} />
    <svg viewBox="0 0 24 24" style={{ position: 'absolute', left: '50%', top: '50%', width: w * 0.3, marginLeft: -w * 0.15, marginTop: -w * 0.15 }}>
      <circle cx="12" cy="12" r="12" fill="rgba(255,255,255,.93)" /><path d="M9.700 7.600v8.800l7.400-4.400z" fill={C.ink} stroke={C.ink} strokeWidth="1" strokeLinejoin="round" />
    </svg>
    <div style={{ position: 'absolute', left: '7%', right: '7%', bottom: '4.500%', height: 5, borderRadius: 9, background: 'rgba(255,255,255,.4)' }}>
      <div style={{ width: `${played * 100}%`, height: '100%', borderRadius: 9, background: '#fff' }} />
    </div>
    {children}
  </div>
);

/** An iPhone Duo that folds: `open` from 0 (the outer screen to the front) to 1 (both pages). */
const Fold: React.FC<{ w: number; inner: React.ReactNode; outer: string; open: number; x: number; y: number; turn?: string; scale?: number; opacity?: number }> = ({ w, inner, outer, open, x, y, turn = '', scale = 1, opacity = 1 }) => {
  const h = (w * 2007) / 2853;
  const rim = w * 0.0125;
  const r = w * 0.05;
  const half = w / 2;
  const page = (side: 'left' | 'right') => (
    <div style={{ position: 'absolute', [side]: 0, top: 0, width: half + rim, height: h + rim * 2, overflow: 'hidden', background: '#0b0b0c', borderRadius: side === 'left' ? `${r}px 0 0 ${r}px` : `0 ${r}px ${r}px 0`, backfaceVisibility: 'hidden', boxShadow: 'inset 0 0 0 2px #77716a' } as React.CSSProperties}>
      <div style={{ position: 'absolute', [side]: rim, top: rim, width: half, height: h, overflow: 'hidden', background: '#fff', borderRadius: side === 'left' ? `${r - rim}px 0 0 ${r - rim}px` : `0 ${r - rim}px ${r - rim}px 0` } as React.CSSProperties}>
        <div style={{ position: 'absolute', [side]: 0, top: 0, width: w, height: h } as React.CSSProperties}>{inner}</div>
        <div style={{ position: 'absolute', inset: 0, background: `rgba(8,8,9,${open < 0.2 ? 1 - open * 3.6 : (1 - open) * 0.35})` }} />
      </div>
    </div>
  );
  return (
    <div style={{ position: 'absolute', left: x - half - rim, top: y - h / 2 - rim, width: w + rim * 2, height: h + rim * 2, perspective: 2600, opacity }}>
      <div style={{ position: 'absolute', inset: 0, transformStyle: 'preserve-3d', transform: `translateX(${-(1 - open) * (half / 2)}px) scale(${scale}) ${turn}` }}>
        <div style={{ position: 'absolute', left: (half + rim) * (1 - Math.max(0, Math.cos((1 - open) * Math.PI))), right: 0, top: 0, bottom: 0, borderRadius: r, boxShadow: '0 60px 110px rgba(30,14,6,.42), 0 14px 34px rgba(30,14,6,.26)' }} />
        {page('right')}
        <div style={{ position: 'absolute', left: 0, top: 0, width: half + rim, height: h + rim * 2, transformStyle: 'preserve-3d', transformOrigin: '100% 50%', transform: `translateZ(1px) rotateY(${(1 - open) * 180}deg)` }}>
          {page('left')}
          <div style={{ position: 'absolute', inset: 0, borderRadius: `0 ${r}px ${r}px 0`, overflow: 'hidden', background: '#0b0b0c', backfaceVisibility: 'hidden', transform: 'rotateY(180deg)', boxShadow: 'inset 0 0 0 2px #77716a' }}>
            <Img src={outer} style={{ position: 'absolute', left: rim, top: rim, width: half - rim, height: h, borderRadius: `${rim}px ${r - rim}px ${r - rim}px ${rim}px` }} />
            <div style={{ position: 'absolute', left: '86%', top: '4.500%', width: '7.500%', aspectRatio: '1', borderRadius: '50%', background: '#000' }} />
          </div>
        </div>
      </div>
    </div>
  );
};
const Screen: React.FC<{ src: string }> = ({ src }) => <Img src={src} style={{ width: '100%', height: '100%', display: 'block' }} />;

/** How a scene comes over the one before it. */
export const Wipe: React.FC<{ kind: 'circle' | 'up' | 'left' | 'cut'; x?: number; y?: number; bg: string; children: React.ReactNode }> = ({ kind, x = 50, y = 50, bg, children }) => {
  const f = useCurrentFrame();
  const p = go(f, 0, OVER, 0, 1, INOUT);
  const clip =
    kind === 'circle' ? `circle(${p * 118}% at ${x}% ${y}%)`
    : kind === 'up' ? `inset(${(1 - p) * 100}% 0 0 0 round ${(1 - p) * 460}px ${(1 - p) * 460}px 0 0)`
    : kind === 'left' ? `inset(0 0 0 ${(1 - p) * 100}%)` : undefined;
  return (
    <AbsoluteFill style={{ background: bg, overflow: 'hidden', clipPath: p < 1 ? clip : undefined }}>
      <AbsoluteFill style={{ transform: `scale(${1 + f * 0.00028})` }}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
};

export const FEED = ['ramen', 'pancakes', 'buddha', 'penne', 'eggs', 'cake', 'beef', 'quinoa', 'soup', 'salmon'];

const Hook: React.FC<P> = ({ lang, m }) => {
  const f = useCurrentFrame();
  const hit = 38;
  // Rushing by, then stopped dead.
  const run = go(f, 0, hit, 0, 1, Easing.bezier(0.3, 0.1, 0.4, 1));
  const n = Math.round(go(f, 0, hit - 3, 12, 247, Easing.out(Easing.quad)));
  const shake = f >= hit ? Math.sin((f - hit) * 2.4) * 16 * Math.exp(-(f - hit) / 5) : 0;
  const grey = go(f, hit, hit + 5, 0, 1);
  const zero = pop(f, hit, 11, 260);
  const speed = 26 * (1 - run);
  return (
    <AbsoluteFill style={{ background: C.ink, transform: `translate(${shake}px, ${shake * 0.6}px) scale(${1.03 + f * 0.0006})` }}>
      <div style={{ position: 'absolute', inset: 0, transform: 'rotate(-7deg) scale(1.18)', filter: `grayscale(${grey}) brightness(${0.72 - grey * 0.36}) blur(${speed * 0.12}px)` }}>
        {[0, 1, 2].map((row) =>
          Array.from({ length: 24 }, (_, i) => {
            const shift = (row % 2 ? 1 : -1) * run * 2700;
            return <Clip key={`${row}-${i}`} src={FEED[(i * 3 + row * 4) % FEED.length]} w={256} h={350} played={random(`${row}${i}`)} style={{ left: (row % 2 ? -3300 : -160) + i * 280 + shift, top: -90 + row * 374, boxShadow: 'none' }} />;
          }),
        )}
      </div>
      <div style={{ position: 'absolute', left: 0, width: W, top: 0, height: H, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 120, color: '#fff', textAlign: 'center', textShadow: '0 8px 50px rgba(0,0,0,.65)' }}>
        <div style={{ transform: `translateX(${(1 - zero) * 260}px) scale(${1 - zero * 0.12})` }}>
          <div style={{ fontFamily: serif('en'), fontSize: 370, lineHeight: 0.95, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}>{n}</div>
          <div style={{ fontFamily: sans(lang), fontWeight: 500, fontSize: 60 }}>{m.saved}</div>
        </div>
        {f >= hit - 1 && (
          <div style={{ width: 460, transform: `scale(${3 - zero * 2})`, opacity: go(f, hit, hit + 3, 0, 1) }}>
            <div style={{ fontFamily: serif('en'), fontStyle: 'italic', fontSize: 370, lineHeight: 0.95, color: '#F0A37C' }}>0</div>
            <div style={{ fontFamily: sans(lang), fontWeight: 500, fontSize: 60 }}>{m.cooked}</div>
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

const VideoIn: React.FC<P> = ({ lang, m }) => {
  const f = useCurrentFrame();
  const cx = 1300;
  const cy = H / 2;
  const land = pop(f, 2, 15, 170);
  const scan = go(f, 14, 36, -4, 104, Easing.inOut(Easing.quad));
  const turn = go(f, 56, 65, 0, 90, IN);
  const phone = go(f, 65, 75, -90, 0);
  const open = go(f, 76, 98, 0, 1, INOUT);
  const spots = [[-370, -300], [395, -285], [-385, 90], [405, -30], [-360, 270], [380, 235]];
  return (
    <>
      <div style={{ position: 'absolute', left: 84, top: 250 }}>
        <Line lang={lang} text={m.video[0]} size={150} width={590} delay={5} color={C.white} />
        <Line lang={lang} text={m.video[1]} size={150} width={590} delay={80} color="#F6D3B8" italic />
      </div>
      {f < 66 && (
        <div style={{ position: 'absolute', left: cx, top: cy, perspective: 1800 }}>
          <Clip src="salmon" w={410} h={700} played={f / 90} style={{ left: -205, top: -350, transform: `scale(${2.6 - land * 1.6 - go(f, 50, 56, 0, 0.06)}) rotate(${(1 - land) * 14 - 3 + go(f, 50, 60, 0, 3)}deg) rotateY(${turn}deg)` }}>
            <div style={{ position: 'absolute', left: 0, right: 0, top: `${scan - 22}%`, height: '22%', background: 'linear-gradient(180deg, rgba(255,255,255,0), rgba(255,236,220,.6))', borderBottom: '6px solid #fff' }} />
          </Clip>
        </div>
      )}
      {f >= 65 && (
        <Fold w={1090} x={cx} y={cy} open={open} outer={cap(lang, 'c-recipe')} inner={<Screen src={cap(lang, 'recipe')} />}
          turn={`rotateY(${phone}deg) rotateZ(${go(f, 76, 104, -2, 0)}deg)`} scale={0.94 + go(f, 76, 134, 0, 0.09, Easing.out(Easing.quad))} />
      )}
      {m.ings.map((name, i) => {
        const out = pop(f, 17 + i * 4, 12, 190);
        const back = go(f, 50 + i, 64 + i, 0, 1, IN);
        const k = out * (1 - back);
        if (f < 17 + i * 4 || back >= 1) return null;
        return <Chip key={name} lang={lang} a={name} b={m.amounts[i]} size={chipSize(name + m.amounts[i], 36, 395)} style={{ left: cx + spots[i][0] * k, top: cy + spots[i][1] * k + Math.sin((f + i * 9) / 7) * 6, transform: `translate(-50%, -50%) scale(${0.25 + k * 0.75}) rotate(${(i % 2 ? 1 : -1) * (4 - k * 2)}deg)` }} />;
      })}
    </>
  );
};

const PlateIn: React.FC<P> = ({ lang, m, kcal }) => {
  const f = useCurrentFrame();
  const x = 1010;
  const y = H / 2;
  const land = pop(f, 1, 14, 190);
  const lock = pop(f, 9, 12, 240);
  const flash = interpolate(f, [21, 23, 32], [0, 1, 0], clamp);
  const kick = f >= 21 ? Math.exp(-(f - 21) / 4) * 0.05 : 0;
  const phone = pop(f, 50, 16, 130);
  const total = Math.round(go(f, 30, 58, 0, 274));
  const numbers = [156, 70, 8, 40];
  const from = [[60, 40], [70, -150], [150, 190], [-120, 60]];
  const to = [[330, -215], [352, -72], [330, 72], [352, 215]];
  return (
    <>
      <div style={{ position: 'absolute', left: 84, top: 250 }}>
        <Line lang={lang} text={m.plate[0]} size={150} width={590} delay={5} color={C.ink} />
        <Line lang={lang} text={m.plate[1]} size={150} width={590} delay={32} color="#7E2F18" italic />
      </div>
      <div style={{ position: 'absolute', left: x - 265, top: y - 345, width: 530, height: 690, borderRadius: 48, overflow: 'hidden', boxShadow: '0 50px 90px rgba(50,22,8,.4)', transform: `translateY(${(1 - land) * 900}px) rotate(${(1 - land) * -16 - 2}deg) scale(${1 - kick})` }}>
        <Img src={photo('table')} style={{ ...cover, objectPosition: '56% 50%', transform: `scale(${1.12 - go(f, 0, 110, 0, 0.1, Easing.linear)})` }} />
        {[0, 1, 2, 3].map((c) => {
          const s = 1 + (1 - lock) * 1.3;
          const l = c % 2 === 0;
          const t = c < 2;
          return <div key={c} style={{ position: 'absolute', width: 74, height: 74, left: 265 + (l ? -205 : 131) * s, top: 345 + (t ? -285 : 211) * s, borderColor: '#fff', borderStyle: 'solid', borderWidth: `${t ? 8 : 0}px ${l ? 0 : 8}px ${t ? 0 : 8}px ${l ? 8 : 0}px`, borderRadius: `${t && l ? 26 : 0}px ${t && !l ? 26 : 0}px ${!t && !l ? 26 : 0}px ${!t && l ? 26 : 0}px`, opacity: go(f, 8, 12, 0, 1) }} />;
        })}
        <div style={{ position: 'absolute', inset: 0, background: '#fff', opacity: flash }} />
      </div>
      <Fold w={1060} x={1625 + (1 - phone) * 700} y={y + 6} open={0} outer={cap(lang, 'c-quick')} inner={null} turn={`rotateZ(${(1 - phone) * 14 + 2}deg)`} />
      {m.foods.map((name, i) => {
        const out = pop(f, 26 + i * 4, 13, 200);
        const gone = go(f, 58 + i * 3, 70 + i * 3, 0, 1, IN);
        if (f < 26 + i * 4 || gone >= 1) return null;
        const px = from[i][0] + (to[i][0] - from[i][0]) * out + gone * 260;
        const py = from[i][1] + (to[i][1] - from[i][1]) * out;
        return <Chip key={name} lang={lang} a={name} b={String(numbers[i])} size={34} style={{ left: x + px, top: y + py, transform: `translate(-30%, -50%) scale(${(0.2 + out * 0.8) * (1 - gone * 0.75)})` }} />;
      })}
      {f >= 30 && (
        <Chip lang={lang} a={`${total} ${kcal}`} size={72} bg={C.clay} style={{ color: '#fff', left: x, top: y + 330, transform: `translate(-50%, -50%) rotate(-2deg) scale(${pop(f, 30, 11, 230) + (f >= 58 ? Math.exp(-(f - 58) / 4) * 0.12 : 0)})`, fontVariantNumeric: 'tabular-nums' }} />
      )}
      <AbsoluteFill style={{ background: '#fff', opacity: flash * 0.55 }} />
    </>
  );
};

const Merge: React.FC<P> = ({ lang, m, tags }) => {
  const f = useCurrentFrame();
  const hit = 42;
  const come = pop(f, 3, 15, 190);
  const gap = (1 - come) * 1100 + 46 + go(f, 27, 35, 0, 90, INOUT) - go(f, 35, hit, 0, 136, IN);
  const lean = go(f, 27, 35, 0, -5, INOUT) + go(f, 35, hit, 0, 17, IN);
  const one = pop(f, hit, 9, 230);
  const ring = go(f, hit, hit + 22, 0, 1);
  const up = go(f, 56, 68, 0, 1, INOUT);
  const y = 443 - up * 205;
  const pill = (i: number) => (
    <div style={{ position: 'absolute', top: y, left: 960, width: 760, height: 190, marginTop: -95, marginLeft: i ? 0 : -760, borderRadius: 99, background: i ? '#E2B08E' : C.cream, color: C.ink, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: sans(lang), fontWeight: 500, fontSize: 82, whiteSpace: 'nowrap', transform: `translateX(${(i ? 1 : -1) * gap}px) skewX(${(i ? 1 : -1) * lean}deg)` }}>
      <span style={{ fontSize: Math.min(82, 1150 / Math.max(1, tags[i].length)) }}>{tags[i]}</span>
    </div>
  );
  return (
    <>
      {f < hit ? <>{pill(0)}{pill(1)}</> : (
        <>
          {[0, 1].map((k) => <div key={k} style={{ position: 'absolute', left: 960, top: 443, width: 1900 * ring * (1 - k * 0.35), height: 1100 * ring * (1 - k * 0.35), transform: 'translate(-50%, -50%)', borderRadius: '50%', border: `${(1 - ring) * 34}px solid ${k ? C.tan : C.clay}` }} />)}
          {Array.from({ length: 26 }, (_, i) => {
            const a = random(`a${i}`) * Math.PI * 2;
            const d = (260 + random(`d${i}`) * 760) * go(f, hit, hit + 26, 0, 1);
            return <div key={i} style={{ position: 'absolute', left: 960 + Math.cos(a) * d * 1.2, top: 443 + Math.sin(a) * d * 0.6, width: 26, height: 26, borderRadius: i % 3 ? 99 : 6, background: [C.cream, C.tan, C.clay, C.sage][i % 4], transform: `scale(${(1 - go(f, hit + 8, hit + 28, 0, 1)) * (0.5 + random(`s${i}`))}) rotate(${d}deg)` }} />;
          })}
          <div style={{ position: 'absolute', left: 960, top: y, transform: `translate(-50%, -50%) scale(${1.5 - one * 0.5}, ${0.55 + one * 0.45})`, background: C.clay, color: '#fff', borderRadius: 999, padding: '30px 96px 40px', fontFamily: serif('en'), fontSize: 150, whiteSpace: 'nowrap', lineHeight: 1.1 }}>
            Dinner <i>Shelf</i>
          </div>
        </>
      )}
      <div style={{ position: 'absolute', left: 110, top: 400 }}>
        <Line lang={lang} text={m.two[0]} size={172} width={1700} delay={59} color={C.white} align="center" />
        <Line lang={lang} text={m.two[1]} size={172} width={1700} delay={65} color="#E2B08E" italic align="center" />
      </div>
    </>
  );
};

/** One word, one screen, one thing that moves: the week, the list, the timer. */
const Beat: React.FC<P & { i: number }> = ({ lang, m, i, start }) => {
  const f = useCurrentFrame();
  const inn = pop(f, 1, 16, 150);
  const film = (from: number, rate: number) => (
    <OffthreadVideo muted src={staticFile(`film/${lang}.mp4`)} trimBefore={Math.round((start + from) * FPS)} playbackRate={rate} style={{ width: '100%', height: '100%', display: 'block' }} />
  );
  const inner = [<Screen key="p" src={cap(lang, 'plan')} />, film(24.8, 1.8), film(15.9, 1.6)][i];
  const side = i % 2 ? -1 : 1;
  const wx = side > 0 ? 80 : 1190;
  const drift = f * 0.5;
  return (
    <>
      <div style={{ position: 'absolute', left: wx, top: 190 }}>
        <Line lang={lang} text={m.beats[i]} size={270} width={650} delay={2} color={i === 1 ? C.ink : '#fff'} italic />
      </div>
      <Fold w={1120} x={(side > 0 ? 1310 : 600) + (1 - inn) * side * 1300} y={H / 2 + 10} open={1} outer={cap(lang, 'c-library')} inner={inner}
        turn={`rotateX(${10 - drift * 0.2}deg) rotateY(${side * (-20 + drift * 0.55)}deg) rotateZ(${side * (3 - drift * 0.08)}deg)`} />
      {i === 0 && ['eggs', 'soup', 'penne', 'pancakes', 'buddha', 'ramen', 'beef'].map((p, k) => {
        const s = pop(f, 6 + k * 3, 10, 260);
        return <Img key={p} src={photo(p)} style={{ position: 'absolute', left: 86 + (k % 4) * 142 + (k > 3 ? 71 : 0), top: 545 + (k > 3 ? 138 : 0) - (1 - s) * 420, width: 124, height: 124, objectFit: 'cover', borderRadius: 99, border: '5px solid #fff', transform: `scale(${Math.max(0, s)})` }} />;
      })}
      {i === 1 && [0, 1, 2].map((k) => {
        const s = pop(f, 8 + k * 7, 10, 260);
        const draw = go(f, 10 + k * 7, 18 + k * 7, 0, 1);
        return (
          <svg key={k} viewBox="0 0 24 24" style={{ position: 'absolute', left: 1200 + k * 200, top: 555, width: 172, transform: `scale(${Math.max(0, s)}) rotate(${(1 - s) * -60}deg)` }}>
            <circle cx="12" cy="12" r="11" fill={[C.clay, C.tan, C.sage][k]} />
            <path d="M7 12.400l3.500 3.400L17.200 9" fill="none" stroke="#fff" strokeWidth="2.400" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={`${draw} 1`} opacity={draw > 0 ? 1 : 0} />
          </svg>
        );
      })}
      {i === 2 && (
        <svg viewBox="0 0 100 100" style={{ position: 'absolute', left: 90, top: 535, width: 290, transform: `scale(${pop(f, 6, 12, 200)})` }}>
          <circle cx="50" cy="50" r="42" fill="none" stroke="rgba(255,255,255,.25)" strokeWidth="9" />
          <circle cx="50" cy="50" r="42" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" pathLength={1} strokeDasharray={`${go(f, 8, 44, 1, 0.12, Easing.inOut(Easing.quad))} 1`} transform="rotate(-90 50 50)" />
          <text x="50" y="57.500" textAnchor="middle" fill="#fff" fontFamily="Bodoni" fontSize="22">{`${Math.floor(go(f, 8, 44, 1200, 140, Easing.inOut(Easing.quad)) / 60)}:${String(Math.floor(go(f, 8, 44, 1200, 140, Easing.inOut(Easing.quad)) % 60)).padStart(2, '0')}`}</text>
        </svg>
      )}
    </>
  );
};

const End: React.FC<P> = ({ lang, m }) => {
  const f = useCurrentFrame();
  const inn = pop(f, 2, 17, 140);
  const open = go(f, 22, 46, 1, 0, INOUT);
  return (
    <>
      <Fold w={1060} x={1390 + (1 - inn) * 900} y={H / 2} open={open} outer={cap(lang, 'c-library')} inner={<Screen src={cap(lang, 'library')} />}
        turn={`rotateY(${go(f, 0, 104, -16, 6, Easing.out(Easing.quad))}deg) rotateZ(${go(f, 22, 50, 0, 3)}deg)`} scale={0.95} />
      <div style={{ position: 'absolute', left: 96, top: 116 }}>
        <div style={{ fontFamily: sans(lang), fontWeight: 500, fontSize: 40, letterSpacing: '.16em', color: C.clay, opacity: go(f, 6, 16, 0, 1), transform: `translateX(${go(f, 6, 18, -60, 0)}px)`, marginBottom: 26 }}>DINNER SHELF</div>
        {m.end.map((line, i) => <Line key={line} lang={lang} text={line} size={168} width={760} delay={12 + i * 10} color={i === 2 ? C.clay : C.ink} italic={i === 2} />)}
      </div>
    </>
  );
};

export const Motion: React.FC<P> = (p) => (
  <AbsoluteFill style={{ background: C.ink }}>
    <Sequence durationInFrames={T.hook + OVER}><Hook {...p} /></Sequence>
    <Sequence from={at.video} durationInFrames={T.video + OVER}><Wipe kind="circle" x={67.7} y={50} bg={C.clay}><VideoIn {...p} /></Wipe></Sequence>
    <Sequence from={at.plate} durationInFrames={T.plate + OVER}><Wipe kind="up" bg={TAN}><PlateIn {...p} /></Wipe></Sequence>
    <Sequence from={at.merge} durationInFrames={T.merge + OVER}><Wipe kind="left" bg={C.ink}><Merge {...p} /></Wipe></Sequence>
    {[C.sage, C.cream, C.clay].map((bg, i) => (
      <Sequence key={i} from={at.beats + i * T.beat} durationInFrames={T.beat + OVER}>
        <Wipe kind={i === 1 ? 'left' : 'up'} bg={bg}><Beat {...p} i={i} /></Wipe>
      </Sequence>
    ))}
    <Sequence from={at.end}><Wipe kind="circle" x={50} y={50} bg={C.cream}><End {...p} /></Wipe></Sequence>
  </AbsoluteFill>
);
