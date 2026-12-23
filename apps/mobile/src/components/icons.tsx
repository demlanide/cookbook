import Svg, { Circle, Path } from 'react-native-svg';

import { color } from '@/theme';

type IconProps = { size?: number; color?: string; strokeWidth?: number };

function stroke(p: IconProps, d: string[], fallbackWidth = 1.8) {
  return (
    <Svg width={p.size ?? 18} height={p.size ?? 18} viewBox="0 0 24 24" fill="none">
      {d.map((path) => (
        <Path
          key={path}
          d={path}
          stroke={p.color ?? color.ink}
          strokeWidth={p.strokeWidth ?? fallbackWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </Svg>
  );
}

export const ChevronLeft = (p: IconProps) => stroke(p, ['m15 5-7 7 7 7']);
export const ChevronRight = (p: IconProps) => stroke(p, ['m9 5 7 7-7 7'], 2);
export const Close = (p: IconProps) => stroke(p, ['M6 6l12 12M18 6 6 18'], 2);
export const Plus = (p: IconProps) => stroke(p, ['M12 5v14M5 12h14'], 2);
export const Swap = (p: IconProps) =>
  stroke(p, ['M20 11a8 8 0 0 0-14.3-4L4 9', 'M4 4v5h5', 'M4 13a8 8 0 0 0 14.3 4L20 15', 'M20 20v-5h-5'], 1.7);
export const Check = (p: IconProps) => stroke(p, ['m5 12.5 4.5 4.5L19 7'], 2.6);
export const Link = (p: IconProps) =>
  stroke(
    p,
    ['M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1', 'M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1'],
    1.7,
  );
export const Basket = (p: IconProps) =>
  stroke(p, ['M5 8h14l-1.4 10.2a2 2 0 0 1-2 1.8H8.4a2 2 0 0 1-2-1.8z', 'M9 8V6a3 3 0 0 1 6 0v2'], 1.6);
export const Pencil = (p: IconProps) => stroke(p, ['M4 20h4L19 9l-4-4L4 16z'], 1.6);
export const Trash = (p: IconProps) => stroke(p, ['M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13'], 1.6);
export const ShareIcon = (p: IconProps) =>
  stroke(p, ['M12 15V3M7.5 7.5 12 3l4.5 4.5', 'M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7'], 1.6);
export const Copy = (p: IconProps) =>
  stroke(
    p,
    [
      'M10 8h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z',
      'M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2',
    ],
    1.6,
  );
export const Camera = (p: IconProps) =>
  stroke(p, ['M4 8h3l2-3h6l2 3h3v11H4z', 'M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z'], 1.6);
export const Barcode = (p: IconProps) =>
  stroke(
    p,
    [
      'M4 8V6a2 2 0 0 1 2-2h2',
      'M16 4h2a2 2 0 0 1 2 2v2',
      'M20 16v2a2 2 0 0 1-2 2h-2',
      'M8 20H6a2 2 0 0 1-2-2v-2',
      'M8 8.5v7M11 8.5v7M13.5 8.5v7M16 8.5v7',
    ],
    1.6,
  );
export const Phone = (p: IconProps) =>
  stroke(p, ['M8 2.5h8a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2z', 'M10 18.5h4'], 1.8);
export const Drop = (p: IconProps) => stroke(p, ['M12 3.5s6 6.6 6 10.9a6 6 0 0 1-12 0c0-4.3 6-10.9 6-10.9z'], 1.6);
export const Warning = (p: IconProps) => stroke(p, ['M12 3 2.5 20h19z', 'M12 10v4M12 17h.01']);

export function Search(p: IconProps) {
  return (
    <Svg width={p.size ?? 18} height={p.size ?? 18} viewBox="0 0 24 24" fill="none">
      <Circle cx="11" cy="11" r="6.5" stroke={p.color ?? color.ink} strokeWidth={1.8} />
      <Path d="m16 16 4 4" stroke={p.color ?? color.ink} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

export function Play(p: IconProps) {
  return (
    <Svg width={p.size ?? 12} height={p.size ?? 12} viewBox="0 0 24 24">
      <Path d="M8 5v14l11-7z" fill={p.color ?? color.ink} />
    </Svg>
  );
}

export function Bookmark(p: IconProps & { filled?: boolean }) {
  const c = p.color ?? color.ink;
  return (
    <Svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24">
      <Path d="M6 4h12v17l-6-4-6 4z" fill={p.filled ? c : 'none'} stroke={c} strokeWidth={1.6} strokeLinejoin="round" />
    </Svg>
  );
}

export function More(p: IconProps) {
  const c = p.color ?? color.ink;
  return (
    <Svg width={p.size ?? 18} height={p.size ?? 18} viewBox="0 0 24 24">
      <Circle cx="5" cy="12" r="1.8" fill={c} />
      <Circle cx="12" cy="12" r="1.8" fill={c} />
      <Circle cx="19" cy="12" r="1.8" fill={c} />
    </Svg>
  );
}

export function Star(p: IconProps & { filled?: boolean }) {
  const c = p.color ?? color.ink;
  return (
    <Svg width={p.size ?? 28} height={p.size ?? 28} viewBox="0 0 24 24">
      <Path
        d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"
        fill={p.filled ? c : 'none'}
        stroke={c}
        strokeWidth={1.4}
        strokeLinejoin="round"
      />
    </Svg>
  );
}
export const Compass = (p: IconProps) =>
  stroke(p, ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z', 'm15.5 8.5-2 5-5 2 2-5z'], 1.6);
export const Person = (p: IconProps) =>
  stroke(p, ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4.5 20a7.5 7.5 0 0 1 15 0'], 1.7);
export const Books = (p: IconProps) =>
  stroke(p, ['M5 4h4v16H5z', 'M9 4h4v16H9z', 'm14 5.2 3.8-1 3.7 15.2-3.8 1z'], 1.6);
export const ForkKnife = (p: IconProps) =>
  stroke(p, ['M7 3v18M4 3v5a3 3 0 0 0 6 0V3', 'M17 21v-7M17 14c-2 0-3-2-3-5s1.5-6 3-6z'], 1.6);
export const ArrowUp = (p: IconProps) => stroke(p, ['M12 19V5M5.5 11.5 12 5l6.5 6.5'], 2.2);
