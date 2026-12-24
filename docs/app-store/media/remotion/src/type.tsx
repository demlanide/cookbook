import React, { useLayoutEffect, useRef, useState } from 'react';
import { continueRender, delayRender, staticFile } from 'remotion';

const FACES: [string, string, string, number][] = [
  ['Bodoni', 'BodoniModa_400Regular', 'normal', 400],
  ['Bodoni', 'BodoniModa_400Regular_Italic', 'italic', 400],
  ['Playfair', 'PlayfairDisplay_400Regular', 'normal', 400],
  ['Playfair', 'PlayfairDisplay_400Regular_Italic', 'italic', 400],
  ['Jost', 'Jost_400Regular', 'normal', 400],
  ['Jost', 'Jost_500Medium', 'normal', 500],
];
export const ready = Promise.all(
  FACES.map(async ([family, file, style, weight]) => {
    const face = new FontFace(family, `url(${staticFile(`fonts/${file}.ttf`)})`, { style, weight: String(weight) });
    document.fonts.add(await face.load());
  }),
);

const SERIF: Record<string, string> = {
  ru: 'Playfair',
  uk: 'Playfair',
  ja: '"Hiragino Mincho ProN"',
  ko: 'AppleMyungjo',
  'zh-Hans': '"Songti SC"',
  'zh-Hant': '"Songti TC"',
};
const SANS: Record<string, string> = {
  ru: '"Helvetica Neue"',
  uk: '"Helvetica Neue"',
  ja: '"Hiragino Sans"',
  ko: '"Apple SD Gothic Neo"',
  'zh-Hans': '"PingFang SC", "Hiragino Sans GB"',
  'zh-Hant': '"PingFang TC", "Hiragino Sans GB"',
};
export const cjk = (lang: string) => ['ja', 'ko', 'zh-Hans', 'zh-Hant'].includes(lang);
export const serif = (lang: string) => `${SERIF[lang] ?? 'Bodoni'}, Bodoni, serif`;
export const sans = (lang: string) => `${SANS[lang] ?? 'Jost'}, Jost, sans-serif`;

/** Where a line may end: between phrases in Japanese, between words in Korean, after punctuation in Chinese headlines. */
const breaks = (lang: string, head: boolean) => (lang === 'ja' ? 'auto-phrase' : lang === 'ko' || (head && lang.startsWith('zh')) ? 'keep-all' : 'normal');

/** A headline with *an italic half*, as large as its box allows. The two halves start on their own lines. */
export const Headline: React.FC<{
  lang: string; text: string; width: number; height: number; max: number; color: string; accent: string; align?: 'left' | 'center'; keep?: boolean;
}> = ({ lang, text, width, height, max, color, accent, align = 'left', keep }) => {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(max);
  const [wait] = useState(() => delayRender('fit the headline'));
  useLayoutEffect(() => {
    ready.then(() => {
      const el = box.current!;
      let s = max;
      do {
        el.style.fontSize = `${s}px`;
        s -= 4;
      } while (s > 60 && (el.scrollHeight > height || el.scrollWidth > width));
      setSize(s + 4);
      continueRender(wait);
    });
  }, []);
  return (
    <div
      ref={box}
      lang={lang}
      style={{
        width, color, textAlign: align, fontFamily: serif(lang), fontSize: size,
        lineHeight: cjk(lang) ? 1.24 : 1.08, letterSpacing: cjk(lang) ? 0 : '-0.012em',
        fontWeight: cjk(lang) ? 600 : 400, wordBreak: keep ? 'keep-all' : breaks(lang, true), textWrap: 'balance',
      } as unknown as React.CSSProperties}
    >
      {text.split('*').filter(Boolean).map((part, i) => (
        <div key={i} style={{ fontStyle: i && !cjk(lang) ? 'italic' : 'normal', color: i ? accent : color }}>
          {part.trim()}
        </div>
      ))}
    </div>
  );
};

export const Sub: React.FC<{ lang: string; text: string; color: string; size?: number; style?: React.CSSProperties }> = ({
  lang, text, color, size = 58, style,
}) => (
  <div lang={lang} style={{ fontFamily: sans(lang), fontSize: size, lineHeight: 1.35, color, wordBreak: breaks(lang, false), textWrap: 'balance', ...style } as unknown as React.CSSProperties}>
    {text}
  </div>
);
