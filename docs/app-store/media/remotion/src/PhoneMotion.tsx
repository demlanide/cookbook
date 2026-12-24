import React from 'react';
import { AbsoluteFill, Easing, Img, OffthreadVideo, Sequence, interpolate, random, staticFile, useCurrentFrame } from 'remotion';
import { Phone } from './Device';
import { C } from './looks';
import { Chip, clamp, Clip, cover, FEED, FPS, go, IN, INOUT, Line, OVER, type P, photo, pop, cap, TAN, Wipe } from './Motion';
import { sans, serif } from './type';

// The store video for an ordinary iPhone, 886 × 1920: the story of Motion.tsx told upright.
const W = 886;
const H = 1920;
const T = { hook: 62, video: 118, plate: 104, merge: 98, beat: 44, end: 92 };
const at = {
  video: T.hook,
  plate: T.hook + T.video,
  merge: T.hook + T.video + T.plate,
  beats: T.hook + T.video + T.plate + T.merge,
  end: T.hook + T.video + T.plate + T.merge + T.beat * 3,
};
export const PHONE_FRAMES = at.end + T.end;
const TALL = (2622 / 1206) * 0.948 + 0.052;

/** A phone by its middle. */
const Held: React.FC<{ w: number; x: number; y: number; src?: string; turn?: string; children?: React.ReactNode }> = ({ w, x, y, src, turn, children }) => (
  <div style={{ position: 'absolute', left: x, top: y, perspective: 2400 }}>
    <Phone src={src} width={w} style={{ left: -w / 2, top: (-w * TALL) / 2, transform: turn }}>{children}</Phone>
  </div>
);
const Words: React.FC<{ lang: string; lines: string[]; at: number[]; colors: string[] }> = ({ lang, lines, at: when, colors }) => (
  <div style={{ position: 'absolute', left: 48, top: 96 }}>
    {lines.map((l, i) => <Line key={l} lang={lang} text={l} size={158} width={790} delay={when[i]} color={colors[i]} italic={i === lines.length - 1} align="center" />)}
  </div>
);

const Hook: React.FC<P> = ({ lang, m }) => {
  const f = useCurrentFrame();
  const hit = 38;
  const run = go(f, 0, hit, 0, 1, Easing.bezier(0.3, 0.1, 0.4, 1));
  const n = Math.round(go(f, 0, hit - 3, 12, 247, Easing.out(Easing.quad)));
  const shake = f >= hit ? Math.sin((f - hit) * 2.4) * 16 * Math.exp(-(f - hit) / 5) : 0;
  const grey = go(f, hit, hit + 5, 0, 1);
  const zero = pop(f, hit, 11, 260);
  return (
    <AbsoluteFill style={{ background: C.ink, transform: `translate(${shake * 0.6}px, ${shake}px) scale(${1.03 + f * 0.0006})` }}>
      <div style={{ position: 'absolute', inset: 0, transform: 'rotate(-7deg) scale(1.2)', filter: `grayscale(${grey}) brightness(${0.68 - grey * 0.36}) blur(${3 * (1 - run)}px)` }}>
        {[0, 1, 2].map((col) =>
          Array.from({ length: 18 }, (_, i) => (
            <Clip key={`${col}-${i}`} src={FEED[(i * 3 + col * 4) % FEED.length]} w={290} h={440} played={random(`${col}${i}`)}
              style={{ left: -16 + col * 312, top: (col % 2 ? -5900 : -260) + i * 462 + (col % 2 ? 1 : -1) * run * 5400, boxShadow: 'none' }} />
          )),
        )}
      </div>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#fff', textAlign: 'center', textShadow: '0 8px 50px rgba(0,0,0,.65)' }}>
        <div style={{ transform: `translateY(${(1 - zero) * 290}px) scale(${1.12 - zero * 0.12})` }}>
          <div style={{ fontFamily: serif('en'), fontSize: 385, lineHeight: 0.95, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}>{n}</div>
          <div style={{ fontFamily: sans(lang), fontWeight: 500, fontSize: 68 }}>{m.saved}</div>
        </div>
        <div style={{ marginTop: 70, transform: `scale(${3 - zero * 2})`, opacity: go(f, hit, hit + 3, 0, 1) }}>
          <div style={{ fontFamily: serif('en'), fontStyle: 'italic', fontSize: 385, lineHeight: 0.95, color: '#F0A37C' }}>0</div>
          <div style={{ fontFamily: sans(lang), fontWeight: 500, fontSize: 68 }}>{m.cooked}</div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

const VideoIn: React.FC<P> = ({ lang, m }) => {
  const f = useCurrentFrame();
  const x = W / 2;
  const y = 1190;
  const land = pop(f, 2, 15, 170);
  const scan = go(f, 14, 36, -4, 104, Easing.inOut(Easing.quad));
  const turn = go(f, 54, 63, 0, 90, IN);
  const phone = pop(f, 63, 13, 130);
  const spots = [[-225, -400], [215, -310], [-245, -110], [215, 20], [-225, 230], [240, 370]];
  return (
    <>
      <Words lang={lang} lines={m.video} at={[5, 66]} colors={[C.white, '#F6D3B8']} />
      {f < 63 && (
        <div style={{ position: 'absolute', left: x, top: y, perspective: 1800 }}>
          <Clip src="salmon" w={590} h={1040} played={f / 90} style={{ left: -295, top: -520, transform: `scale(${2.2 - land * 1.2 - go(f, 48, 54, 0, 0.06)}) rotate(${(1 - land) * 14 - 3 + go(f, 48, 58, 0, 3)}deg) rotateY(${turn}deg)` }}>
            <div style={{ position: 'absolute', left: 0, right: 0, top: `${scan - 22}%`, height: '22%', background: 'linear-gradient(180deg, rgba(255,255,255,0), rgba(255,236,220,.6))', borderBottom: '6px solid #fff' }} />
          </Clip>
        </div>
      )}
      {f >= 63 && <Held w={640} x={x} y={y} src={cap(lang, 'recipe')} turn={`rotateY(${(phone - 1) * 90}deg) scale(${0.95 + go(f, 63, 118, 0, 0.09, Easing.out(Easing.quad))}) rotateZ(${(1 - phone) * -4}deg)`} />}
      {m.ings.map((name, i) => {
        const out = pop(f, 17 + i * 4, 12, 190);
        const back = go(f, 48 + i, 62 + i, 0, 1, IN);
        const k = out * (1 - back);
        if (f < 17 + i * 4 || back >= 1) return null;
        return <Chip key={name} lang={lang} a={name} b={m.amounts[i]} size={36} style={{ left: x + spots[i][0] * k, top: y + spots[i][1] * k + Math.sin((f + i * 9) / 7) * 6, transform: `translate(-50%, -50%) scale(${0.25 + k * 0.75}) rotate(${(i % 2 ? 1 : -1) * (4 - k * 2)}deg)` }} />;
      })}
    </>
  );
};

const PlateIn: React.FC<P> = ({ lang, m, kcal }) => {
  const f = useCurrentFrame();
  const land = pop(f, 1, 14, 190);
  const lock = pop(f, 9, 12, 240);
  const flash = interpolate(f, [21, 23, 32], [0, 1, 0], clamp);
  const kick = f >= 21 ? Math.exp(-(f - 21) / 4) * 0.05 : 0;
  const move = go(f, 54, 70, 0, 1, INOUT);
  const phone = pop(f, 57, 16, 120);
  const total = Math.round(go(f, 28, 50, 0, 274));
  const numbers = [156, 70, 8, 40];
  const to = [[-190, -300], [215, -170], [-170, 40], [225, 170]];
  // A long name sits nearer the middle, so its label stays inside the picture.
  const side = (i: number, name: string) => Math.sign(to[i][0]) * Math.min(Math.abs(to[i][0]), Math.max(0, W / 2 - 18 - (name.length * 20 + 130) / 2));
  return (
    <>
      <Words lang={lang} lines={m.plate} at={[5, 30]} colors={[C.ink, '#7E2F18']} />
      <Held w={620} x={530 + (1 - phone) * 300} y={1290 + (1 - phone) * 1500} src={cap(lang, 'quick')} turn={`rotateZ(${(1 - phone) * 16 + 2}deg)`} />
      <div style={{ position: 'absolute', left: W / 2 - move * 205, top: 1130 - move * 370, transform: `scale(${1 - move * 0.42})` }}>
        <div style={{ position: 'absolute', left: -340, top: -500, width: 680, height: 1000, borderRadius: 62, overflow: 'hidden', boxShadow: '0 50px 90px rgba(50,22,8,.4)', transform: `translateY(${(1 - land) * 1500}px) rotate(${(1 - land) * -16 - 2 - move * 4}deg) scale(${1 - kick})` }}>
          <Img src={photo('table')} style={{ ...cover, objectPosition: '56% 50%', transform: `scale(${1.12 - go(f, 0, 110, 0, 0.1, Easing.linear)})` }} />
          {[0, 1, 2, 3].map((c) => {
            const s = 1 + (1 - lock) * 1.3;
            const l = c % 2 === 0;
            const t = c < 2;
            return <div key={c} style={{ position: 'absolute', width: 90, height: 90, left: 340 + (l ? -270 : 180) * s, top: 500 + (t ? -430 : 340) * s, borderColor: '#fff', borderStyle: 'solid', borderWidth: `${t ? 10 : 0}px ${l ? 0 : 10}px ${t ? 0 : 10}px ${l ? 10 : 0}px`, borderRadius: `${t && l ? 32 : 0}px ${t && !l ? 32 : 0}px ${!t && !l ? 32 : 0}px ${!t && l ? 32 : 0}px`, opacity: go(f, 8, 12, 0, 1) }} />;
          })}
          <div style={{ position: 'absolute', inset: 0, background: '#fff', opacity: flash }} />
        </div>
        {f >= 28 && (
          <Chip lang={lang} a={`${total} ${kcal}`} size={98} bg={C.clay} style={{ color: '#fff', left: 0, top: 480, transform: `translate(-50%, -50%) rotate(-2deg) scale(${pop(f, 28, 11, 230) + (f >= 50 ? Math.exp(-(f - 50) / 4) * 0.12 : 0)})`, fontVariantNumeric: 'tabular-nums' }} />
        )}
      </div>
      {m.foods.map((name, i) => {
        const out = pop(f, 25 + i * 4, 13, 200);
        const gone = go(f, 56 + i * 2, 70 + i * 2, 0, 1, IN);
        if (f < 25 + i * 4 || gone >= 1) return null;
        return <Chip key={name} lang={lang} a={name} b={String(numbers[i])} size={40} style={{ left: W / 2 + side(i, name) * out * (1 - gone) + gone * 90, top: 1130 + to[i][1] * out + gone * (260 - to[i][1]), transform: `translate(-50%, -50%) scale(${(0.2 + out * 0.8) * (1 - gone * 0.75)})` }} />;
      })}
      <AbsoluteFill style={{ background: '#fff', opacity: flash * 0.55 }} />
    </>
  );
};

const Merge: React.FC<P> = ({ lang, m, tags }) => {
  const f = useCurrentFrame();
  const hit = 42;
  const come = pop(f, 3, 15, 190);
  const gap = (1 - come) * 1000 + 40 + go(f, 27, 35, 0, 110, INOUT) - go(f, 35, hit, 0, 150, IN);
  const one = pop(f, hit, 9, 230);
  const ring = go(f, hit, hit + 22, 0, 1);
  const y = H / 2 - go(f, 56, 68, 0, 1, INOUT) * 300;
  return (
    <>
      {f < hit ? [0, 1].map((i) => (
        <div key={i} style={{ position: 'absolute', left: 63, width: 760, height: 210, top: H / 2 - (i ? 0 : 210), transform: `translateY(${(i ? 1 : -1) * gap}px)`, borderRadius: 120, background: i ? '#E2B08E' : C.cream, color: C.ink, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: sans(lang), fontWeight: 500, fontSize: Math.min(92, 1250 / Math.max(1, tags[i].length)), whiteSpace: 'nowrap' }}>{tags[i]}</div>
      )) : (
        <>
          {[0, 1].map((k) => <div key={k} style={{ position: 'absolute', left: W / 2, top: H / 2, width: 1500 * ring * (1 - k * 0.35), height: 1500 * ring * (1 - k * 0.35), transform: 'translate(-50%, -50%)', borderRadius: '50%', border: `${(1 - ring) * 34}px solid ${k ? C.tan : C.clay}` }} />)}
          {Array.from({ length: 28 }, (_, i) => {
            const a = random(`a${i}`) * Math.PI * 2;
            const d = (260 + random(`d${i}`) * 800) * go(f, hit, hit + 26, 0, 1);
            return <div key={i} style={{ position: 'absolute', left: W / 2 + Math.cos(a) * d * 0.6, top: H / 2 + Math.sin(a) * d * 1.1, width: 28, height: 28, borderRadius: i % 3 ? 99 : 6, background: [C.cream, C.tan, C.clay, C.sage][i % 4], transform: `scale(${(1 - go(f, hit + 8, hit + 28, 0, 1)) * (0.5 + random(`s${i}`))}) rotate(${d}deg)` }} />;
          })}
          <div style={{ position: 'absolute', left: W / 2, top: y, transform: `translate(-50%, -50%) scale(${0.6 + one * 0.4}, ${1.6 - one * 0.6})`, background: C.clay, color: '#fff', borderRadius: 999, padding: '26px 64px 34px', fontFamily: serif('en'), fontSize: 108, whiteSpace: 'nowrap', lineHeight: 1.1 }}>
            Dinner <i>Shelf</i>
          </div>
        </>
      )}
      <div style={{ position: 'absolute', left: 68, top: 880 }}>
        <Line lang={lang} text={m.two[0]} size={150} width={750} delay={59} color={C.white} align="center" />
        <Line lang={lang} text={m.two[1]} size={150} width={750} delay={65} color="#E2B08E" italic align="center" />
      </div>
    </>
  );
};

const Beat: React.FC<P & { i: number }> = ({ lang, m, i, start }) => {
  const f = useCurrentFrame();
  const inn = pop(f, 1, 16, 150);
  const side = i % 2 ? -1 : 1;
  const film = (from: number, rate: number) => (
    <OffthreadVideo muted src={staticFile(`film/${lang}.mp4`)} trimBefore={Math.round((start + from) * FPS)} playbackRate={rate} style={{ width: '100%', height: '100%', display: 'block' }} />
  );
  const left = go(f, 8, 44, 1200, 140, Easing.inOut(Easing.quad));
  return (
    <>
      <div style={{ position: 'absolute', left: 48, top: 70 }}>
        <Line lang={lang} text={m.beats[i]} size={250} width={790} delay={2} color={i === 1 ? C.ink : '#fff'} italic align="center" />
      </div>
      <Held w={690} x={W / 2 + (1 - inn) * side * 1000} y={1390} src={i ? undefined : cap(lang, 'plan')} turn={`rotateX(${8 - f * 0.1}deg) rotateY(${side * (-18 + f * 0.5)}deg) rotateZ(${side * (3 - f * 0.05)}deg)`}>
        {i === 1 ? film(24.8, 1.8) : i === 2 ? film(15.9, 1.6) : null}
      </Held>
      {i === 0 && ['eggs', 'soup', 'penne', 'pancakes', 'buddha'].map((p, k) => {
        const s = pop(f, 6 + k * 3, 10, 260);
        return <Img key={p} src={photo(p)} style={{ position: 'absolute', left: 58 + k * 156, top: 425 - (1 - s) * 420, width: 146, height: 146, objectFit: 'cover', borderRadius: 99, border: '6px solid #fff', transform: `scale(${Math.max(0, s)})` }} />;
      })}
      {i === 1 && [0, 1, 2].map((k) => {
        const s = pop(f, 8 + k * 7, 10, 260);
        const draw = go(f, 10 + k * 7, 18 + k * 7, 0, 1);
        return (
          <svg key={k} viewBox="0 0 24 24" style={{ position: 'absolute', left: 153 + k * 205, top: 415, width: 170, transform: `scale(${Math.max(0, s)}) rotate(${(1 - s) * -60}deg)` }}>
            <circle cx="12" cy="12" r="11" fill={[C.clay, C.tan, C.sage][k]} />
            <path d="M7 12.4l3.5 3.4L17.2 9" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={`${draw} 1`} opacity={draw > 0 ? 1 : 0} />
          </svg>
        );
      })}
      {i === 2 && (
        <svg viewBox="0 0 100 100" style={{ position: 'absolute', left: W / 2 - 105, top: 400, width: 210, transform: `scale(${pop(f, 6, 12, 200)})` }}>
          <circle cx="50" cy="50" r="42" fill="none" stroke="rgba(255,255,255,.25)" strokeWidth="9" />
          <circle cx="50" cy="50" r="42" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" pathLength={1} strokeDasharray={`${left / 1200} 1`} transform="rotate(-90 50 50)" />
          <text x="50" y="57.5" textAnchor="middle" fill="#fff" fontFamily="Bodoni" fontSize="22">{`${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`}</text>
        </svg>
      )}
    </>
  );
};

const End: React.FC<P> = ({ lang, m }) => {
  const f = useCurrentFrame();
  const inn = pop(f, 2, 17, 120);
  return (
    <>
      <div style={{ position: 'absolute', left: 48, top: 92, width: 790, textAlign: 'center' }}>
        <div style={{ fontFamily: sans(lang), fontWeight: 500, fontSize: 40, letterSpacing: '.16em', color: C.clay, opacity: go(f, 6, 16, 0, 1), marginBottom: 14 }}>DINNER SHELF</div>
        {m.end.map((line, i) => <Line key={line} lang={lang} text={line} size={158} width={790} delay={12 + i * 10} color={i === 2 ? C.clay : C.ink} italic={i === 2} align="center" />)}
      </div>
      <Held w={700} x={W / 2} y={1560 + (1 - inn) * 1300} src={cap(lang, 'library')} turn={`rotateY(${go(f, 0, 92, -26, 8, Easing.out(Easing.quad))}deg) rotateZ(${go(f, 0, 60, 6, -2)}deg)`} />
    </>
  );
};

export const PhoneMotion: React.FC<P> = (p) => (
  <AbsoluteFill style={{ background: C.ink }}>
    <Sequence durationInFrames={T.hook + OVER}><Hook {...p} /></Sequence>
    <Sequence from={at.video} durationInFrames={T.video + OVER}><Wipe kind="circle" x={50} y={62} bg={C.clay}><VideoIn {...p} /></Wipe></Sequence>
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
