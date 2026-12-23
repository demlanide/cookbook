import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { color } from '@/theme';

/** Liquid Glass exists from iOS 26; elsewhere the same shape is drawn nearly opaque with a soft shadow. */
const HAS_GLASS = isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/** A floating control's background. Never put it under an animated opacity: iOS stops drawing the glass. */
export function Glass({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  if (HAS_GLASS)
    return (
      <GlassView glassEffectStyle="regular" colorScheme="light" style={style}>
        {children}
      </GlassView>
    );
  return <View style={[styles.solid, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  solid: {
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderWidth: 1,
    borderColor: color.borderSoft,
    shadowColor: color.ink,
    shadowOpacity: 0.1,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
});
