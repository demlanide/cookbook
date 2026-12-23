import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { color, font } from '@/theme';

/** Liquid Glass exists from iOS 26; elsewhere the same shape is drawn nearly opaque with a soft shadow. */
export const HAS_GLASS = isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/** A floating control's background. Never put it under an animated opacity: iOS stops drawing the glass. */
export function Glass({
  children,
  style,
  tint,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Colours the glass, for the one main action. */
  tint?: string;
}) {
  if (HAS_GLASS)
    return (
      <GlassView glassEffectStyle="regular" colorScheme="light" tintColor={tint} style={style}>
        {children}
      </GlassView>
    );
  return <View style={[styles.solid, !!tint && { backgroundColor: tint }, style]}>{children}</View>;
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

/** A page's action floating at the bottom, 56 high. `main` is the black one. */
export function GlassButton({
  label,
  icon,
  iconOnly,
  main,
  onPress,
  style,
}: {
  label: string;
  icon?: ReactNode;
  iconOnly?: boolean;
  main?: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Glass tint={main ? color.ink : undefined} style={[styles.button, iconOnly && styles.round, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={({ pressed }) => [styles.press, pressed && { opacity: 0.6 }]}
      >
        {icon}
        {!iconOnly && (
          <Text numberOfLines={1} style={[styles.label, main && { color: color.onInk }]}>
            {label}
          </Text>
        )}
      </Pressable>
    </Glass>
  );
}

const styles = StyleSheet.create({
  button: { height: 56, borderRadius: 28 },
  round: { width: 56 },
  press: {
    flex: 1,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  label: { fontFamily: font.medium, fontSize: 15, color: color.ink },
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
