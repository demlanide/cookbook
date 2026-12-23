import React from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';
import { Device } from './Device';
import { C, LOOKS } from './looks';
import { Headline, Sub, sans } from './type';

const Arch: React.FC<{ photo: string; x: number; y: number; w: number; h: number; at?: string }> = ({ photo, x, y, w, h, at }) => (
  <div style={{ position: 'absolute', left: x, top: y, width: w, height: h, borderRadius: `${w / 2}px ${w / 2}px 0 0`, overflow: 'hidden' }}>
    <Img src={staticFile(`img/${photo}.jpg`)} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: at }} />
  </div>
);

export const Shot: React.FC<{ lang: string; n: number; words: [string, string][] }> = ({ lang, n, words }) => {
  const look = LOOKS[n - 1];
  const [title, sub] = words[n - 1] ?? ['', ''];
  const cap = (name: string) => staticFile(`cap/${lang}/${name}.png`);

  /** Words across the middle, above or below the phone. */
  const middle = (top: number, height = 330) => (
    <div style={{ position: 'absolute', left: 150, width: 2553, top, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 30 }}>
      <Headline lang={lang} text={title} width={2553} height={height} max={156} color={look.ink} accent={look.accent} align="center" />
      <Sub lang={lang} text={sub} color={look.sub} style={{ textAlign: 'center' }} />
    </div>
  );
  /** Words in a column beside it. */
  const column = (left: number, width: number, extra?: React.ReactNode) => (
    <div style={{ position: 'absolute', left, width, top: 0, bottom: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 48 }}>
      <Headline lang={lang} text={title} width={width} height={1000} max={184} color={look.ink} accent={look.accent} />
      <Sub lang={lang} text={sub} color={look.sub} size={62} />
      {extra}
    </div>
  );

  const scene = () => {
    switch (n) {
      case 1:
        return <>{middle(120)}<Device open src={cap('library')} width={2060} style={{ left: 396, top: 620 }} /></>;
      case 2:
        return (
          <>
            {column(170, 1130, (
              <div style={{ alignSelf: 'flex-start', display: 'flex', alignItems: 'center', gap: 26, background: C.white, borderRadius: 99, padding: '30px 52px 30px 40px', fontFamily: sans('en'), fontSize: 48, color: C.ink }}>
                <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke={C.clay} strokeWidth="2" strokeLinecap="round"><path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.200 1.200M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.200-1.200" /></svg>
                https://…/gochujang-tofu-bowls
              </div>
            ))}
            <Arch photo="ingredients" x={1400} y={430} w={800} h={1577} at="50% 50%" />
            <Device src={cap('c-recipe')} width={1010} style={{ left: 1700, top: 270 }} />
          </>
        );
      case 3:
        return <><Device open src={cap('recipe')} width={2060} style={{ left: 396, top: -90 }} />{middle(1450)}</>;
      case 4:
        return <><Device open src={cap('cook')} width={2380} style={{ left: -870, top: 160 }} />{column(1640, 1060)}</>;
      case 5:
        return <>{middle(120)}<Device open src={cap('plan')} width={2060} style={{ left: 396, top: 620 }} /></>;
      case 6:
        return <>{column(150, 1160)}<Device open src={cap('groceries')} width={2380} style={{ left: 1400, top: 160 }} /></>;
      case 7:
        return <>{middle(120)}<Device open src={cap('meals')} width={2380} style={{ left: 236, top: 620 }} /></>;
      case 8:
        return (
          <>
            <Arch photo="table" x={960} y={620} w={560} h={1387} at="62% 50%" />
            <Device src={cap('c-quick')} width={1010} style={{ left: 170, top: 270 }} />
            {column(1660, 1050)}
          </>
        );
      case 9:
        return <><Device open src={cap('have')} width={2060} style={{ left: 396, top: -90 }} />{middle(1450)}</>;
      default:
        return (
          <>
            {middle(120)}
            <Device open src={cap('cook')} width={1880} style={{ left: 820, top: 660 }} />
            <Device src={cap('c-groceries')} width={830} style={{ left: 150, top: 700 }} />
          </>
        );
    }
  };
  return <AbsoluteFill style={{ background: look.bg, overflow: 'hidden' }}>{scene()}</AbsoluteFill>;
};
