import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  useWindowDimensions,
  View,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '@/i18n';
import { useScreen } from '@/lib/screen';
import { color, font, type } from '@/theme';

import { Line } from './line';

/** Bodoni display title. Wrap the emphasised words in <Italic>. */
export function Display({
  size,
  italic,
  fit,
  children,
  style,
}: {
  size: number;
  italic?: boolean;
  /** One line, with smaller letters when the words are too long for it. */
  fit?: boolean;
  children: ReactNode;
  style?: StyleProp<TextStyle>;
}) {
  return (
    <Text
      accessibilityRole="header"
      {...(fit && { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5 })}
      style={[
        {
          fontFamily: italic ? font.displayItalic : font.display,
          fontSize: size,
          lineHeight: Math.round(size * 1.22),
          letterSpacing: size >= 30 ? -0.02 * size : 0,
          // Bodoni italic leans past the end of its box; room on the right keeps the last letter whole.
          paddingRight: Math.round(size * (italic ? 0.12 : 0.08)),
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
  return <Line style={[type.eyebrow, style]}>{children}</Line>;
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
      <Line style={styles.primaryLabel}>{label}</Line>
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
      <Line style={styles.secondaryLabel}>{label}</Line>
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
          ? { backgroundColor: color.tonal }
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
/** Close to the iOS keyboard's own curve, so the sheet and the keyboard move as one. */
const KEYBOARD_EASE = Easing.bezier(0.2, 0.9, 0.3, 1);

export function Sheet({
  visible,
  onClose,
  afterClose,
  children,
  label,
  flush = false,
}: {
  visible: boolean;
  onClose: () => void;
  /**
   * Runs once the sheet is fully gone. Open the next sheet, a full-screen screen or the share sheet
   * from here, not while this one is sliding away: iOS can't present over a closing modal, and the
   * screen stops answering touches.
   */
  afterClose?: () => void;
  children: ReactNode;
  label: string;
  /** The list in it runs to the bottom of the screen and brings its own room at the end. */
  flush?: boolean;
}) {
  const afterCloseRef = useRef(afterClose);
  useEffect(() => {
    afterCloseRef.current = afterClose;
  }, [afterClose]);
  const insets = useSafeAreaInsets();
  const bottomPad = Math.max(insets.bottom, 20) + 16;
  // Broad screens: as wide as it needs, and on iPhone Duo open wide on the page right of the fold.
  const { width, height: windowHeight } = useWindowDimensions();
  const place =
    width < 600
      ? null
      : width >= 800 && insets.right > 0
        ? { width: width / 2 - insets.right, marginLeft: width / 2 }
        : { width: Math.min(560, width), alignSelf: 'center' as const };
  // iPhone Duo closed: a sheet tall enough to reach the clock at the side keeps clear of it.
  const { side, strip, stripTop } = useScreen();
  const [tall, setTall] = useState(0);
  const [raised, setRaised] = useState(0);
  const besideClock = !!side && width < 600 && windowHeight - tall - raised < stripTop;
  // Kept mounted while it slides away.
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  const [shown] = useState(() => new Animated.Value(0));
  const [lift] = useState(() => new Animated.Value(0));
  const translateY = useMemo(
    () => Animated.add(lift, shown.interpolate({ inputRange: [0, 1], outputRange: [480, 0] })),
    [lift, shown],
  );

  useEffect(() => {
    if (visible) {
      Animated.timing(shown, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(shown, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (!finished) return;
        setMounted(false);
        // iOS says when the modal is really gone (onDismiss); elsewhere, now is the moment.
        if (Platform.OS !== 'ios') afterCloseRef.current?.();
      });
    }
  }, [visible, shown]);

  // Rides on top of the keyboard, in step with it, when a field in the sheet is focused.
  useEffect(() => {
    if (!mounted) return;
    const above = (height: number) => -Math.max(0, height - (bottomPad - 16));
    const move = (to: number, duration?: number) =>
      Animated.timing(lift, {
        toValue: to,
        duration: duration || 250,
        easing: KEYBOARD_EASE,
        useNativeDriver: true,
      }).start();
    const open = Keyboard.metrics();
    if (open) {
      lift.setValue(above(open.height));
      setRaised(-above(open.height));
    }
    const show = Keyboard.addListener('keyboardWillShow', (e) => {
      setRaised(-above(e.endCoordinates.height));
      move(above(e.endCoordinates.height), e.duration);
    });
    const hide = Keyboard.addListener('keyboardWillHide', (e) => {
      setRaised(0);
      move(0, e.duration);
    });
    return () => {
      show.remove();
      hide.remove();
      lift.setValue(0);
    };
  }, [mounted, lift, bottomPad]);

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      onRequestClose={onClose}
      onDismiss={() => afterCloseRef.current?.()}
      statusBarTranslucent
    >
      <View style={styles.sheetRoot}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, { opacity: shown }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('Close')} />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          accessibilityLabel={label}
          onLayout={(e) => setTall(e.nativeEvent.layout.height)}
          style={[
            styles.sheet,
            place,
            besideClock && { [side === 'left' ? 'paddingLeft' : 'paddingRight']: strip },
            { paddingBottom: flush ? 0 : bottomPad, transform: [{ translateY }] },
          ]}
        >
          {/* White under the sheet, so the keyboard's rounded corners show white, not the scrim. */}
          <View style={styles.skirt} />
          <View style={styles.grabber} />
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

/** Toggle pill: diets, allergies, pantry staples. Tonal when on. */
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
      <Line style={[styles.chipLabel, { fontSize: size >= 44 ? 14 : 13 }, selected && { color: color.onTonal }]}>
        {label}
      </Line>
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
  // Like the tab bar: the pill slides to the chosen option and the labels fade as it passes.
  const index = Math.max(
    0,
    options.findIndex(([key]) => key === value),
  );
  const [inner, setInner] = useState(0);
  const segW = inner > 0 ? (inner - SEG_GAP * (options.length - 1)) / options.length : 0;
  const pos = useRef(new Animated.Value(index)).current;
  useEffect(() => {
    Animated.spring(pos, { toValue: index, useNativeDriver: false, damping: 18, stiffness: 220, mass: 0.8 }).start();
  }, [pos, index]);
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={styles.segmented}
      onLayout={(e) => setInner(e.nativeEvent.layout.width - SEG_PAD * 2 - 2)}
    >
      {segW > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.segmentPill,
            {
              width: segW,
              height,
              borderRadius: height / 2,
              transform: [{ translateX: Animated.multiply(pos, segW + SEG_GAP) }],
            },
          ]}
        />
      )}
      {options.map(([key, text], i) => {
        const on = key === value;
        return (
          <Pressable
            key={key}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onChange(key)}
            style={[styles.segment, { height, borderRadius: height / 2 }]}
          >
            <Animated.Text
              style={[
                styles.segmentLabel,
                {
                  color: pos.interpolate({
                    inputRange: [i - 1, i, i + 1],
                    outputRange: [color.muted, color.onTonal, color.muted],
                    extrapolate: 'clamp',
                  }),
                },
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {text}
            </Animated.Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const SEG_PAD = 4;
const SEG_GAP = 4;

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
      <Line accessibilityLiveRegion="polite" style={styles.stepValue}>
        {value}
      </Line>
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
        <Line style={type.bodyMedium}>{title}</Line>
        {note ? <Text style={type.small}>{note}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: color.mark, false: '#D8D7D2' }}
        accessibilityLabel={title}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { borderWidth: 1, borderColor: color.border, backgroundColor: color.bg, justifyContent: 'center' },
  chipOn: { backgroundColor: color.tonal, borderColor: color.tonal },
  chipLabel: { fontFamily: font.medium, color: color.ink },
  segmented: {
    flexDirection: 'row',
    gap: SEG_GAP,
    padding: SEG_PAD,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: color.borderSoft,
  },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  segmentPill: { position: 'absolute', top: SEG_PAD, left: SEG_PAD, backgroundColor: color.tonal },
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
  sheetRoot: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: color.scrim },
  skirt: { position: 'absolute', left: 0, right: 0, top: '100%', height: 1000, backgroundColor: color.bg },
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
