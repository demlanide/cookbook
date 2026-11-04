import type { TextStyle } from 'react-native';

/** Tokens from the Dinner Shelf design canvas. Keep in sync with the design, not the other way round. */
export const color = {
  bg: '#FFFFFF',
  ink: '#111111',
  muted: '#666660',
  body: '#444440',
  surface: '#F4F4F2',
  line: '#EDEDEA',
  border: '#E0E0DC',
  borderSoft: '#E6E6E3',
  borderStrong: '#BDBDB8',
  accent: '#9C4126',
  scrim: 'rgba(17, 17, 17, 0.35)',
  onInk: '#FFFFFF',
  onInkMuted: '#D8D7D2',
} as const;

/** Family names as registered by useFonts in the root layout. */
export const font = {
  display: 'BodoniModa_500Medium',
  displayItalic: 'BodoniModa_500Medium_Italic',
  body: 'Jost_400Regular',
  medium: 'Jost_500Medium',
  semibold: 'Jost_600SemiBold',
} as const;

export const space = { gutter: 20 } as const;

export const type = {
  /** Small uppercase section label: "COLLECTIONS", "128 RECIPES". */
  eyebrow: {
    fontFamily: font.medium,
    fontSize: 11,
    letterSpacing: 2.4,
    textTransform: 'uppercase',
    color: color.muted,
  },
  /** Accent source label on cards: "TIKTOK". */
  source: {
    fontFamily: font.semibold,
    fontSize: 10,
    letterSpacing: 1.8,
    textTransform: 'uppercase',
    color: color.accent,
  },
  body: { fontFamily: font.body, fontSize: 15, color: color.ink },
  bodyMedium: { fontFamily: font.medium, fontSize: 15, color: color.ink },
  small: { fontFamily: font.body, fontSize: 12, color: color.muted },
  link: {
    fontFamily: font.medium,
    fontSize: 13,
    color: color.ink,
    textDecorationLine: 'underline',
  },
} satisfies Record<string, TextStyle>;
