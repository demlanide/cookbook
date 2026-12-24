import React from 'react';
import { AbsoluteFill, staticFile } from 'remotion';
import { Device } from './Device';
import { C, LOOKS } from './looks';
import { PlateCard, VideoCard } from './Cards';
import { Headline, Sub, sans } from './type';

export const Shot: React.FC<{ lang: string; n: number; words: [string, string][]; tags: string[]; kcal: string }> = ({ lang, n, words, tags, kcal }) => {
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
        return (
          <>
            {middle(110)}
            <Device open src={cap('recipe')} width={1660} style={{ left: 596, top: 700 }} />
            <VideoCard width={590} style={{ left: 90, top: 790, transform: 'rotate(-5deg)' }} />
            <PlateCard width={640} lang={lang} kcal={kcal} style={{ left: 2130, top: 960, transform: 'rotate(5deg)' }} />
          </>
        );
      case 2:
        return (
          <>
            {column(150, 1040)}
            <Device src={cap('c-recipe')} width={950} style={{ left: 1800, top: 440 }} />
            <VideoCard width={600} style={{ left: 1220, top: 230, transform: 'rotate(-4deg)' }} />
          </>
        );
      case 3:
        return (
          <>
            <Device src={cap('c-quick')} width={950} style={{ left: 730, top: 440 }} />
            <PlateCard width={660} lang={lang} kcal={kcal} style={{ left: 90, top: 230, transform: 'rotate(-4deg)' }} />
            {column(1790, 960)}
          </>
        );
      case 4:
        return (
          <>
            {middle(110, 310)}
            <Device open src={cap('meals')} width={2060} style={{ left: 396, top: 800 }} />
            <div style={{ position: 'absolute', left: 100, right: 100, top: 712, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 34, fontFamily: sans(lang), fontWeight: 500, fontSize: 64, color: C.ink }}>
              {tags.map((tag, i) => (
                <React.Fragment key={tag}>
                  {i > 0 && <span style={{ width: 110, height: 110, borderRadius: 99, background: C.clay, color: C.white, fontSize: 84, lineHeight: '100px', textAlign: 'center', margin: '0 -56px', zIndex: 1 }}>+</span>}
                  <span style={{ background: i ? '#E2B08E' : C.cream, borderRadius: 99, padding: '34px 90px', whiteSpace: 'nowrap', boxShadow: '0 24px 50px rgba(0,0,0,.35)' }}>{tag}</span>
                </React.Fragment>
              ))}
            </div>
          </>
        );
      case 5:
        return <><Device open src={cap('recipe')} width={2060} style={{ left: 396, top: -90 }} />{middle(1450)}</>;
      case 6:
        return <><Device open src={cap('cook')} width={2380} style={{ left: -870, top: 160 }} />{column(1640, 1060)}</>;
      case 7:
        return <>{middle(120)}<Device open src={cap('plan')} width={2060} style={{ left: 396, top: 620 }} /></>;
      case 8:
        return <>{column(150, 1160)}<Device open src={cap('groceries')} width={2380} style={{ left: 1400, top: 160 }} /></>;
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
