import type { ReactNode } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, font, type } from '@/theme';

/** Bodoni display title. Wrap the emphasised words in <Italic>. */
export function Display({
  size,
  italic,
  children,
  style,
}: {
  size: number;
  italic?: boolean;
  children: ReactNode;
  style?: StyleProp<TextStyle>;
}) {
  return (
    <Text
      accessibilityRole="header"
      style={[
        {
          fontFamily: italic ? font.displayItalic : font.display,
          fontSize: size,
          lineHeight: Math.round(size * 1.22),
          letterSpacing: size >= 30 ? -0.02 * size : 0,
          color: color.ink,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

export function Italic({ children }: { children: ReactNode }) {
  return <Text style={{ fontFamily: font.displayItalic }}>{children}</Text>;
}

export function Eyebrow({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[type.eyebrow, style]}>{children}</Text>;
}

type ButtonProps = Omit<PressableProps, 'style' | 'children'> & {
  label: string;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  tone?: 'ink' | 'danger';
};

/** Full-width black pill, 56 high: the one main action on a screen. */
export function PrimaryButton({ label, icon, style, tone = 'ink', ...rest }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.primary,
        { backgroundColor: tone === 'danger' ? color.accent : color.ink, opacity: pressed ? 0.85 : 1 },
        style,
      ]}
      {...rest}
    >
      {icon}
      <Text style={styles.primaryLabel}>{label}</Text>
    </Pressable>
  );
}

/** Outlined pill for the secondary action. */
export function SecondaryButton({ label, icon, style, ...rest }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      style={({ pressed }) => [styles.secondary, { opacity: pressed ? 0.7 : 1 }, style]}
      {...rest}
    >
      {icon}
      <Text style={styles.secondaryLabel}>{label}</Text>
    </Pressable>
  );
}

/** 44pt round icon button. `filled` = black, otherwise white with a hairline. */
export function CircleButton({
  children,
  filled,
  bare,
  style,
  ...rest
}: Omit<PressableProps, 'style'> & {
  children: ReactNode;
  filled?: boolean;
  /** White with no border, for use over photos. */
  bare?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={4}
      style={({ pressed }) => [
        styles.circle,
        filled
          ? { backgroundColor: color.ink }
          : { backgroundColor: color.bg, borderWidth: bare ? 0 : 1, borderColor: color.border },
        { opacity: pressed ? 0.75 : 1 },
        style,
      ]}
      {...rest}
    >
      {children}
    </Pressable>
  );
}

/** Bottom sheet with the design's grabber, 28pt top corners and dimmed backdrop. */
export function Sheet({
  visible,
  onClose,
  children,
  label,
}: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  label: string;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.scrim}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View
          accessibilityViewIsModal
          accessibilityLabel={label}
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 20) + 16 }]}
        >
          <View style={styles.grabber} />
          {children}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  primary: {
    height: 56,
    borderRadius: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 20,
  },
  primaryLabel: { fontFamily: font.medium, fontSize: 16, color: color.onInk },
  secondary: {
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: color.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 20,
  },
  secondaryLabel: { fontFamily: font.medium, fontSize: 15, color: color.ink },
  circle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  scrim: { flex: 1, backgroundColor: color.scrim, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: color.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 10,
    paddingHorizontal: 20,
    gap: 14,
  },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: color.border },
});
