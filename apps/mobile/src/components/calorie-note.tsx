import { Text, type StyleProp, type TextStyle } from 'react-native';

import { t } from '@/i18n';
import { color, type } from '@/theme';

/** Calories and macros are estimates; say so next to the numbers where they matter most. */
export const CALORIE_NOTE = {
  recipe: t('Calories are estimates, worked out from the ingredients. Brands and portions change them.'),
  day: t('Calories are estimates, not exact counts.'),
  quick: t('Calories are estimates. Tap an item to correct it.'),
} as const;

export function CalorieNote({ where, style }: { where: keyof typeof CALORIE_NOTE; style?: StyleProp<TextStyle> }) {
  return (
    <Text style={[type.small, { color: color.muted, fontSize: 12, lineHeight: 17 }, style]}>{CALORIE_NOTE[where]}</Text>
  );
}
