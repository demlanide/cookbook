import React from 'react';
import { Img, staticFile } from 'remotion';
import { C } from './looks';
import { sans } from './type';

const SHADOW = '0 60px 100px rgba(40,24,12,.32), 0 14px 34px rgba(40,24,12,.22)';
const fill: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' };

/** A cooking video as any app shows one: upright, a play button, how far it is. No network's own marks. */
export const VideoCard: React.FC<{ width: number; played?: number; style?: React.CSSProperties }> = ({ width: w, played = 0.38, style }) => (
  <div style={{ position: 'absolute', width: w, height: w * 1.72, borderRadius: w * 0.09, overflow: 'hidden', boxShadow: SHADOW, background: '#ddd', ...style }}>
    <Img src={staticFile('img/salmon.jpg')} style={fill} />
    <div style={{ ...fill, background: 'linear-gradient(180deg, rgba(0,0,0,.18), rgba(0,0,0,0) 30%, rgba(0,0,0,0) 60%, rgba(0,0,0,.5))' }} />
    <div style={{ position: 'absolute', left: '50%', top: '50%', width: w * 0.3, height: w * 0.3, margin: `${-w * 0.15}px 0 0 ${-w * 0.15}px`, borderRadius: '50%', background: 'rgba(255,255,255,.94)' }}>
      <svg viewBox="0 0 24 24" style={{ width: '100%', height: '100%' }}><path d="M9.700 7.600v8.800c0 .5.500.800.900.500l6.700-4.400a.6.6 0 0 0 0-1l-6.700-4.400a.6.6 0 0 0-.9.500z" fill={C.ink} /></svg>
    </div>
    <svg viewBox="0 0 24 96" fill="none" stroke="#fff" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round" style={{ position: 'absolute', right: w * 0.05, bottom: w * 0.2, width: w * 0.11 }}>
      <path d="M12 20s-7.500-4.600-7.500-10A4.200 4.200 0 0 1 12 7.500 4.200 4.200 0 0 1 19.500 10c0 5.400-7.500 10-7.500 10z" fill="#fff" />
      <path d="M4 40h16v11h-9l-4 4v-4H4z" />
      <path d="M12 86V72m-5 5 5-5 5 5M5 84v6h14v-6" />
    </svg>
    <div style={{ position: 'absolute', left: w * 0.07, right: w * 0.07, bottom: w * 0.08, height: w * 0.014, borderRadius: 9, background: 'rgba(255,255,255,.4)' }}>
      <div style={{ width: `${played * 100}%`, height: '100%', borderRadius: 9, background: '#fff' }} />
    </div>
  </div>
);

/** A plate in the camera's frame, with what it comes to. */
export const PlateCard: React.FC<{ width: number; lang: string; kcal: string; style?: React.CSSProperties }> = ({ width: w, lang, kcal, style }) => {
  const corner = (x: 'left' | 'right', y: 'top' | 'bottom') => {
    const line = `${w * 0.012}px solid #fff`;
    return (
      <div
        style={{
          position: 'absolute', [x]: '9%', [y]: '8%', width: w * 0.13, height: w * 0.13,
          [x === 'left' ? 'borderLeft' : 'borderRight']: line, [y === 'top' ? 'borderTop' : 'borderBottom']: line,
          [`border${y === 'top' ? 'Top' : 'Bottom'}${x === 'left' ? 'Left' : 'Right'}Radius`]: w * 0.05,
        }}
      />
    );
  };
  return (
    <div style={{ position: 'absolute', width: w, height: w * 1.28, borderRadius: w * 0.09, overflow: 'hidden', boxShadow: SHADOW, background: '#333', ...style }}>
      <Img src={staticFile('img/table.jpg')} style={{ ...fill, objectPosition: '56% 50%' }} />
      {corner('left', 'top')}{corner('right', 'top')}{corner('left', 'bottom')}{corner('right', 'bottom')}
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: '15%', display: 'flex', justifyContent: 'center' }}>
        <div style={{ background: C.white, borderRadius: 999, padding: `${w * 0.028}px ${w * 0.07}px`, fontFamily: sans(lang), fontWeight: 500, fontSize: w * 0.085, color: C.ink, whiteSpace: 'nowrap' }}>274 {kcal}</div>
      </div>
    </div>
  );
};
