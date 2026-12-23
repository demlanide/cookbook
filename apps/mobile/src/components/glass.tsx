import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { color } from '@/theme';

/** Liquid Glass exists from iOS 26; elsewhere the same shape is drawn nearly opaque with a soft shadow. */
export const HAS_GLASS = isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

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

/** How far the glass runs past the edges it is cut to. */
const RIM = 24;

/** Glass from edge to edge. Drawn past the edges it is cut to, so its bright rim never shows as a frame. */
export function EdgeGlass({ style }: { style?: StyleProp<ViewStyle> }) {
  return (
    <View pointerEvents="none" style={[style, styles.cut]}>
      <Glass style={styles.past}>{null}</Glass>
    </View>
  );
}

const styles = StyleSheet.create({
  cut: { overflow: 'hidden' },
  past: { position: 'absolute', top: -RIM, left: -RIM, right: -RIM, bottom: -RIM },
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
