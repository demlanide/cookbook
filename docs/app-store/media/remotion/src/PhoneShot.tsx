import React from 'react';
import { AbsoluteFill, staticFile } from 'remotion';
import { PlateCard, VideoCard } from './Cards';
import { Phone } from './Device';
import { C, LOOKS } from './looks';
import { Headline, Sub, sans } from './type';

/** The ten pictures for an ordinary iPhone, 1206 × 2622. */
export const PhoneShot: React.FC<{ lang: string; n: number; words: [string, string][]; tags: string[]; kcal: string }> = ({ lang, n, words, tags, kcal }) => {
  const look = LOOKS[n - 1];
  const [title, sub] = words[n - 1] ?? ['', ''];
  const cap = (name: string) => staticFile(`cap/${lang}/${name}.png`);
  const text = (place: React.CSSProperties) => (
    <div style={{ position: 'absolute', left: 70, width: 1066, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 26, ...place }}>
      <Headline lang={lang} text={title} width={1066} height={430} max={132} color={look.ink} accent={look.accent} align="center" />
      <Sub lang={lang} text={sub} color={look.sub} size={47} style={{ textAlign: 'center' }} />
    </div>
  );
  const top = text({ top: 110 });
  const bottom = text({ bottom: 120 });

  const scene = () => {
    switch (n) {
      case 1:
        return (
          <>
            {top}
            <Phone src={cap('recipe')} width={760} style={{ left: 223, top: 760 }} />
            <VideoCard width={370} style={{ left: 20, top: 680, transform: 'rotate(-6deg)' }} />
            <PlateCard width={500} lang={lang} kcal={kcal} style={{ left: 760, top: 1880, transform: 'rotate(6deg)' }} />
          </>
        );
      case 2:
        return (
          <>
            {top}
            <Phone src={cap('recipe')} width={830} style={{ left: 330, top: 890 }} />
            <VideoCard width={450} style={{ left: 50, top: 670, transform: 'rotate(-5deg)' }} />
          </>
        );
      case 3:
        return (
          <>
            {top}
            <Phone src={cap('quick')} width={830} style={{ left: 46, top: 890 }} />
            <PlateCard width={560} lang={lang} kcal={kcal} style={{ left: 610, top: 1760, transform: 'rotate(5deg)' }} />
          </>
        );
      case 4:
        return (
          <>
            {top}
            <Phone src={cap('meals')} width={900} style={{ left: 153, top: 830 }} />
            <div style={{ position: 'absolute', left: 0, right: 0, top: 690, display: 'flex', justifyContent: 'center', alignItems: 'center', fontFamily: sans(lang), fontWeight: 500, fontSize: 50, color: C.ink }}>
              {tags.map((tag, i) => (
                <React.Fragment key={tag}>
                  {i > 0 && <span style={{ width: 92, height: 92, borderRadius: 99, background: C.clay, color: C.white, fontSize: 70, lineHeight: '84px', textAlign: 'center', margin: '0 -24px', zIndex: 1, flexShrink: 0 }}>+</span>}
                  <span style={{ background: i ? '#E2B08E' : C.cream, borderRadius: 99, padding: '28px 58px', whiteSpace: 'nowrap', boxShadow: '0 24px 50px rgba(0,0,0,.35)' }}>{tag}</span>
                </React.Fragment>
              ))}
            </div>
          </>
        );
      case 5:
        return <><Phone src={cap('penne')} width={960} style={{ left: 123, top: -195 }} />{bottom}</>;
      case 6:
        return <>{top}<Phone src={cap('cook')} width={940} style={{ left: 133, top: 640 }} /></>;
      case 7:
        return <>{top}<Phone src={cap('plan')} width={940} style={{ left: 133, top: 640 }} /></>;
      case 8:
        return <><Phone src={cap('groceries')} width={960} style={{ left: 123, top: -195 }} />{bottom}</>;
      case 9:
        return <>{top}<Phone src={cap('have')} width={940} style={{ left: 133, top: 640 }} /></>;
      default:
        return <>{top}<Phone src={cap('library')} width={930} style={{ left: 138, top: 620 }} /></>;
    }
  };
  return <AbsoluteFill style={{ background: look.bg, overflow: 'hidden' }}>{scene()}</AbsoluteFill>;
};
