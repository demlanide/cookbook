import React from 'react';
import { Img } from 'remotion';

const SHADOW = '0 70px 120px rgba(40,24,12,.30), 0 18px 40px rgba(40,24,12,.20)';

/** An iPhone Duo around a capture of its screen: `open` for the inner one, otherwise the outer. */
export const Device: React.FC<{ src?: string; open?: boolean; width: number; style?: React.CSSProperties; children?: React.ReactNode }> = ({
  src, open, width, style, children,
}) => {
  const rim = open ? width * 0.0125 : width * 0.026;
  const radius = open ? width * 0.05 : width * 0.115;
  const inner = width - rim * 2;
  const height = inner * (open ? 2007 / 2853 : 2034 / 1398);
  return (
    <div
      style={{
        position: 'absolute', width, height: height + rim * 2, borderRadius: radius, background: '#0b0b0c',
        boxShadow: `${SHADOW}, inset 0 0 0 ${Math.max(3, width * 0.0025)}px #8d8780, inset 0 0 0 ${width * 0.005}px #2a2826`, ...style,
      }}
    >
      <div style={{ position: 'absolute', left: rim, top: rim, width: inner, height, borderRadius: radius - rim, overflow: 'hidden', background: '#fff' }}>
        {src && <Img src={src} style={{ width: '100%', height: '100%', display: 'block' }} />}
        {children}
        {open ? (
          <div style={{ position: 'absolute', left: '48.8%', width: '2.4%', top: 0, bottom: 0, background: 'linear-gradient(90deg, rgba(0,0,0,0), rgba(0,0,0,.05) 50%, rgba(0,0,0,0))' }} />
        ) : (
          <div style={{ position: 'absolute', left: '85.8%', top: '4.3%', width: '8%', aspectRatio: '1', borderRadius: '50%', background: '#000' }} />
        )}
      </div>
    </div>
  );
};

/** An ordinary iPhone with its island, around a capture of its screen. */
export const Phone: React.FC<{ src?: string; width: number; style?: React.CSSProperties; children?: React.ReactNode }> = ({ src, width, style, children }) => {
  const rim = width * 0.026;
  const inner = width - rim * 2;
  const height = (inner * 2622) / 1206;
  const r = inner * 0.152;
  return (
    <div style={{ position: 'absolute', width, height: height + rim * 2, borderRadius: r + rim, background: '#0b0b0c', boxShadow: `${SHADOW}, inset 0 0 0 ${width * 0.004}px #8d8780, inset 0 0 0 ${width * 0.008}px #2a2826`, ...style }}>
      <div style={{ position: 'absolute', left: rim, top: rim, width: inner, height, borderRadius: r, overflow: 'hidden', background: '#fff' }}>
        {src && <Img src={src} style={{ width: '100%', height: '100%', display: 'block' }} />}
        {children}
        <div style={{ position: 'absolute', left: '38.2%', top: '1.6%', width: '23.6%', height: '4.15%', borderRadius: 999, background: '#000' }} />
      </div>
    </div>
  );
};
