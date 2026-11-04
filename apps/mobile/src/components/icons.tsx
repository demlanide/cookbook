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
