import { BodoniModa_500Medium, BodoniModa_500Medium_Italic } from '@expo-google-fonts/bodoni-moda';
import { Jost_400Regular, Jost_500Medium, Jost_600SemiBold } from '@expo-google-fonts/jost';
import { Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold } from '@expo-google-fonts/manrope';
import { PlayfairDisplay_500Medium, PlayfairDisplay_500Medium_Italic } from '@expo-google-fonts/playfair-display';

import { font } from './theme';

const all: Record<string, number> = {
  BodoniModa_500Medium,
  BodoniModa_500Medium_Italic,
  Jost_400Regular,
  Jost_500Medium,
  Jost_600SemiBold,
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  PlayfairDisplay_500Medium,
  PlayfairDisplay_500Medium_Italic,
};

/** What this language's `font` names: only these are loaded at start. */
export const fonts = Object.fromEntries(Object.values(font).map((name) => [name, all[name]]));
