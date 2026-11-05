import { useEffect, useState, type ReactNode } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  StyleSheet,
  Switch,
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
  // Sits on top of the keyboard when a field in it is focused ("New collection", quick add).
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', () => setKeyboard(true));
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboard(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={styles.scrim}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View
          accessibilityViewIsModal
          accessibilityLabel={label}
          style={[styles.sheet, { paddingBottom: keyboard ? 16 : Math.max(insets.bottom, 20) + 16 }]}
        >
          <View style={styles.grabber} />
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Toggle pill: diets, allergies, pantry staples. Black when on. */
export function Chip({
  label,
  selected,
  onPress,
  size = 44,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  size?: number;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.chip,
        { height: size, borderRadius: size / 2, paddingHorizontal: size >= 44 ? 18 : 14 },
        selected && styles.chipOn,
      ]}
    >
      <Text style={[styles.chipLabel, { fontSize: size >= 44 ? 14 : 13 }, selected && { color: color.onInk }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/** One-of-several choice in a hairline capsule, the chosen option filled black. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  height = 40,
}: {
  options: [T, string][];
  value: T;
  onChange: (v: T) => void;
  label: string;
  height?: number;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.segmented}>
      {options.map(([key, text]) => {
        const on = key === value;
        return (
          <Pressable
            key={key}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onChange(key)}
            style={[styles.segment, { height, borderRadius: height / 2 }, on && { backgroundColor: color.ink }]}
          >
            <Text style={[styles.segmentLabel, on && { color: color.onInk }]} numberOfLines={1}>
              {text}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** − value + with round 40pt buttons. */
export function Stepper({
  value,
  onLess,
  onMore,
  lessLabel,
  moreLabel,
  bordered = true,
}: {
  value: string;
  onLess: () => void;
  onMore: () => void;
  lessLabel: string;
  moreLabel: string;
  bordered?: boolean;
}) {
  const btn = [styles.stepBtn, bordered ? styles.stepBtnBordered : { backgroundColor: color.surface }];
  return (
    <View style={styles.stepper}>
      <Pressable accessibilityRole="button" accessibilityLabel={lessLabel} onPress={onLess} style={btn}>
        <Text style={styles.stepSign}>−</Text>
      </Pressable>
      <Text accessibilityLiveRegion="polite" style={styles.stepValue}>
        {value}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={moreLabel} onPress={onMore} style={btn}>
        <Text style={styles.stepSign}>+</Text>
      </Pressable>
    </View>
  );
}

/** Title, note and a switch, as used for "Log to Meals", "Add ingredients to Groceries". */
export function SwitchRow({
  title,
  note,
  value,
  onChange,
}: {
  title: string;
  note?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <View style={styles.switchRow}>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={type.bodyMedium}>{title}</Text>
        {note ? <Text style={type.small}>{note}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: color.ink, false: '#D8D7D2' }}
        accessibilityLabel={title}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { borderWidth: 1, borderColor: color.border, backgroundColor: color.bg, justifyContent: 'center' },
  chipOn: { backgroundColor: color.ink, borderColor: color.ink },
  chipLabel: { fontFamily: font.medium, color: color.ink },
  segmented: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: color.borderSoft,
  },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  segmentLabel: { fontFamily: font.medium, fontSize: 13, color: color.muted },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  stepBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  stepBtnBordered: { borderWidth: 1, borderColor: color.border, backgroundColor: color.bg },
  stepSign: { fontFamily: font.body, fontSize: 18, color: color.ink },
  stepValue: { minWidth: 64, textAlign: 'center', fontFamily: font.semibold, fontSize: 16, color: color.ink },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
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
