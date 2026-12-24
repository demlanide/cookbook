import React from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';
import { PlateCard, VideoCard } from './Cards';
import { Phone } from './Device';
import { C } from './looks';
import { Headline } from './type';

type Props = { lang: string; words: [string, string][]; tags: string[]; kcal: string };

/** A dish seen from above, as a round plate: only there to fill the edges, which the App Store may cut off. */
const Dish: React.FC<{ img: string; size: number; x: number; y: number }> = ({ img, size, x, y }) => (
  <div style={{ position: 'absolute', left: x - size / 2, top: y - size / 2, width: size, height: size, borderRadius: '50%', overflow: 'hidden', border: `${size * 0.03}px solid ${C.paper}`, boxSizing: 'border-box', boxShadow: '0 50px 90px rgba(30,12,4,.35)' }}>
    <Img src={staticFile(`img/${img}.jpg`)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
  </div>
);

/** The top of the product page, 3840 × 1646. The headline is inside Apple's safe area, 1646 × 661 at 1097, 493;
 * an iPhone shows about 700 to 3150 across. */
export const Header: React.FC<Props> = ({ lang, words, kcal }) => (
  <AbsoluteFill style={{ background: C.clay }}>
    <Dish img="buddha" size={760} x={250} y={330} />
    <Dish img="ramen" size={640} x={600} y={1400} />
    <Dish img="soup" size={420} x={110} y={1080} />
    <Dish img="penne" size={760} x={3490} y={1360} />
    <Dish img="quinoa" size={640} x={3270} y={230} />
    <Dish img="cake" size={420} x={3740} y={620} />
    <VideoCard width={470} style={{ left: 790, top: 420, transform: 'rotate(-6deg)' }} />
    <PlateCard width={560} lang={lang} kcal={kcal} style={{ left: 2540, top: 470, transform: 'rotate(6deg)' }} />
    <div style={{ position: 'absolute', left: 1340, width: 1130, top: 443, height: 761, display: 'flex', alignItems: 'center' }}>
      <Headline lang={lang} text={words[0][0]} width={1130} height={740} max={196} color={C.white} accent="#F3D9C4" align="center" />
    </div>
  </AbsoluteFill>
);

/** The column is too narrow for Chrome to keep Japanese phrases whole: these are the places where a line may end. */
const narrow = (text: string) => text.replace(/(と)(?=カ)|(の)(?=ア)/g, '$&\u200b');

/** The app among search results, 3840 × 2560. Apple's safe area: 2168 × 1030 at 836, 765. */
export const Search: React.FC<Props> = ({ lang, words, kcal }) => (
  <AbsoluteFill style={{ background: C.cream }}>
    <div style={{ position: 'absolute', left: 836, width: 730, top: 765, height: 1030, display: 'flex', alignItems: 'center' }}>
      <Headline lang={lang} text={narrow(words[0][0])} keep={lang === 'ja'} width={730} height={960} max={190} color={C.ink} accent={C.clay} />
    </div>
    <Phone src={staticFile(`cap/${lang}/meals.png`)} width={960} style={{ left: 2010, top: 560 }} />
    <VideoCard width={430} style={{ left: 1625, top: 1060, transform: 'rotate(-6deg)' }} />
    <PlateCard width={500} lang={lang} kcal={kcal} style={{ left: 2700, top: 800, transform: 'rotate(6deg)' }} />
  </AbsoluteFill>
);
