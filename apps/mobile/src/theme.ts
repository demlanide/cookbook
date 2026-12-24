import type { TextStyle } from 'react-native';

import { lang } from '@/i18n';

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
  /**
   * Black (`ink` as a fill) is only for the one action that moves people forward: PrimaryButton, saving,
   * cooking, paying. Whatever is merely chosen, or a smaller button, is `tonal` with ink on it.
   */
  tonal: '#E7E1D5',
  onTonal: '#111111',
  /** Ticks, done marks and progress, with white on top. */
  mark: '#6F675B',
} as const;

/** Bodoni has no Cyrillic, and Jost lacks the Ukrainian і, ї, є and ґ. */
const cyrillic = lang === 'ru' || lang === 'uk';

/**
 * Family names as registered by useFonts in the root layout (src/fonts.ts). Japanese, Korean and Chinese
 * letters aren't in any of them: the system draws those in its own font.
 */
export const font = {
  display: cyrillic ? 'PlayfairDisplay_500Medium' : 'BodoniModa_500Medium',
  displayItalic: cyrillic ? 'PlayfairDisplay_500Medium_Italic' : 'BodoniModa_500Medium_Italic',
  /** For text that is only a number: Playfair's digits hang below the line and run into what is under them. */
  digits: 'BodoniModa_500Medium',
  digitsItalic: 'BodoniModa_500Medium_Italic',
  body: lang === 'uk' ? 'Manrope_400Regular' : 'Jost_400Regular',
  medium: lang === 'uk' ? 'Manrope_500Medium' : 'Jost_500Medium',
  semibold: lang === 'uk' ? 'Manrope_600SemiBold' : 'Jost_600SemiBold',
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
