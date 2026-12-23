import { router, Stack, useRoute } from 'expo-router';
import { useNavigationState } from 'expo-router/react-navigation';
import { type ComponentProps, type ComponentRef, type ReactNode, type Ref } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EdgeGlass, Glass } from '@/components/glass';
import { Close, Search } from '@/components/icons';
import { CircleButton } from '@/components/ui';
import { t } from '@/i18n';
import { useScreen } from '@/lib/screen';
import { color, font, space, type } from '@/theme';
import { Line } from './line';

/**
 * The frame every modal shares. The bar is the system's own, with nothing behind it: its buttons are
 * pinned Liquid Glass and what's scrolled fades to white under them. At the bottom, buttons sit on
 * glass that the content runs beneath.
 */

type Options = Exclude<ComponentProps<typeof Stack.Screen>['options'], ((...args: never[]) => unknown) | undefined>;

const ios = Platform.OS === 'ios';

/** The fade behind the bar, down to a little below its buttons. */
const FADE_HEIGHT = 76;
/** Where a modal's scroll is at its top: that far above zero, under the bar. On Android the bar is outside it. */
export const SCROLL_TOP = ios ? -70 : 0;

/** Closes a modal; opened straight from a link there is nothing behind it but the tabs. */
export const closeModal = () => (router.canGoBack() ? router.back() : router.replace('/'));

export type BarButton = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Drawn as a symbol on iOS instead of the words. */
  symbol?: 'xmark' | 'checkmark' | 'square.and.pencil';
  /** The one thing the modal is for, such as Save. */
  main?: boolean;
};

const item = (b: BarButton) => ({
  type: 'button' as const,
  label: b.label,
  accessibilityLabel: b.label,
  onPress: b.onPress,
  disabled: b.disabled,
  tintColor: color.ink,
  labelStyle: { fontFamily: font.medium, fontSize: 15, color: color.ink },
  ...(b.symbol ? { icon: { type: 'sfSymbol' as const, name: b.symbol } } : {}),
  ...(b.main ? { variant: 'prominent' as const } : {}),
  // Each on its own piece of glass, as separate things to do.
  sharesBackground: false,
});

function PlainButton({ b }: { b: BarButton }) {
  if (b.symbol === 'xmark')
    return (
      <CircleButton onPress={b.onPress} accessibilityLabel={b.label} style={{ width: 40, height: 40 }}>
        <Close size={14} />
      </CircleButton>
    );
  return (
    <Pressable accessibilityRole="button" disabled={b.disabled} hitSlop={10} onPress={b.onPress}>
      <Line style={[type.bodyMedium, b.main && { fontFamily: font.semibold }, b.disabled && { opacity: 0.4 }]}>
        {b.label}
      </Line>
    </Pressable>
  );
}

type Bar = {
  /** Small, in the middle. */
  title?: string;
  /** Large, on the left, for modals whose name should stay in sight. */
  heading?: ReactNode;
  left?: BarButton[];
  /** From the corner inwards. The cross unless given. Further into the sheet the way back takes its place. */
  right?: BarButton[];
};

function barOptions({ title = '', heading, left = [], right = [cross()] }: Bar, first: boolean): Options {
  if (!first) {
    const closes = (b: BarButton) => b.onPress === closeModal;
    left = left.filter((b) => !closes(b));
    right = right.filter((b) => !closes(b));
  }
  // A screen that asks before it is left keeps its own cross instead of the way back.
  const headerBackVisible = !first && !left.some((b) => b.symbol === 'xmark');
  if (ios)
    return {
      title,
      headerBackVisible,
      unstable_headerLeftItems: () => [
        ...(heading ? [{ type: 'custom' as const, element: <>{heading}</>, hidesSharedBackground: true }] : []),
        ...left.map(item),
      ],
      // iOS lays them out left to right, so the corner's comes last.
      unstable_headerRightItems: () => [...right].reverse().map(item),
    };
  const row = (buttons: BarButton[]) => (
    <View style={styles.row}>
      {buttons.map((b) => (
        <PlainButton key={b.label} b={b} />
      ))}
    </View>
  );
  return {
    title,
    headerBackVisible,
    headerLeft: heading || left.length ? () => heading ?? row(left) : undefined,
    headerRight: () => row([...right].reverse()),
  };
}

export const cross = (onPress: () => void = closeModal, label = t('Close')): BarButton => ({
  label,
  onPress,
  symbol: 'xmark',
});

/** What every screen of the sheet starts with; each says what's in its bar with ModalBar. */
export const sheetScreen: Options = {
  headerShown: true,
  headerShadowVisible: false,
  headerTitleAlign: 'center',
  headerTintColor: color.ink,
  headerBackButtonDisplayMode: 'minimal',
  headerTitleStyle: { fontFamily: font.medium, fontSize: 15, color: color.muted },
  contentStyle: { backgroundColor: color.bg },
  title: '',
  // ModalScroll draws the fade there itself.
  scrollEdgeEffects: { top: 'hidden' },
  ...(ios ? { headerTransparent: true } : { headerStyle: { backgroundColor: color.bg } }),
};

/** The bar of the modal it is rendered in. Every modal has one: on its own it is the cross, or the way back. */
export function ModalBar(bar: Bar) {
  const key = useRoute().key;
  const first = useNavigationState((state) => state.routes[0]?.key === key);
  const { side } = useScreen();
  // iPhone Duo puts the bar's buttons in the strip, and a bar left empty folds up: the page would
  // start under the fade. Something unseen in it keeps it open.
  const empty = !!side && !bar.title && !bar.heading && !bar.left?.length;
  return (
    <Stack.Screen options={barOptions(empty ? { ...bar, heading: <View style={styles.holder} /> } : bar, first)} />
  );
}

/** What the scroll goes under at the top: white at the buttons, gone just below them. */
export const BarFade = () => (ios ? <View pointerEvents="none" style={styles.barFade} /> : null);

/** A modal's scroll: it starts below the bar and fades out under it. Must be the first thing in the screen. */
export function ModalScroll({
  under = 0,
  contentContainerStyle,
  ...rest
}: ComponentProps<typeof ScrollView> & {
  ref?: Ref<ComponentRef<typeof ScrollView>>;
  /** Height of what floats over its end. */
  under?: number;
}) {
  return (
    <>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        // Lets scrollTo reach SCROLL_TOP, which is above zero.
        scrollToOverflowEnabled
        keyboardShouldPersistTaps="handled"
        {...rest}
        contentContainerStyle={[styles.body, contentContainerStyle, { paddingBottom: under + 24 }]}
      />
      <BarFade />
    </>
  );
}

/** The modal's buttons at the bottom, over the scroll. `onHeight` is for the scroll's `under`. */
export function ModalFooter({ children, onHeight }: { children: ReactNode; onHeight: (height: number) => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      onLayout={(e) => onHeight(Math.round(e.nativeEvent.layout.height))}
      style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) + 4 }]}
    >
      <EdgeGlass style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}

/** Height of the field in a dock. */
const FIELD = 52;

/**
 * A floating field at the bottom, as on the tabs: glass from the edge of the screen to its middle,
 * the scroll beneath, and on top of the keyboard while typing.
 */
export function ModalDock({
  keyboard,
  onHeight,
  children,
}: {
  keyboard: number;
  onHeight: (height: number) => void;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const bottom = keyboard ? keyboard + 8 : Math.max(insets.bottom - 6, 12);
  return (
    <View
      pointerEvents="box-none"
      onLayout={(e) => onHeight(Math.round(e.nativeEvent.layout.height))}
      style={[styles.dock, { paddingBottom: bottom }]}
    >
      <EdgeGlass style={[styles.dockGlass, { height: bottom + FIELD / 2 }]} />
      {children}
    </View>
  );
}

export function DockSearch({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (text: string) => void;
  placeholder: string;
}) {
  return (
    <Glass style={styles.field}>
      <View style={styles.fieldRow}>
        <Search size={18} />
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={color.muted}
          accessibilityLabel={placeholder}
          style={styles.input}
          autoCorrect={false}
          returnKeyType="search"
          maxLength={100}
        />
        {!!value && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Clear search')}
            hitSlop={12}
            onPress={() => onChange('')}
          >
            <Close size={12} color={color.muted} />
          </Pressable>
        )}
      </View>
    </Glass>
  );
}

const styles = StyleSheet.create({
  holder: { width: 1, height: 36 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  body: { paddingHorizontal: space.gutter, paddingTop: 4, gap: 18 },
  barFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: FADE_HEIGHT,
    backgroundImage:
      'linear-gradient(to bottom, #FFFFFF 0%, #FFFFFF 58%, rgba(255,255,255,0.86) 72%, rgba(255,255,255,0.4) 88%, rgba(255,255,255,0) 100%)',
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.gutter,
    paddingTop: 12,
    gap: 10,
  },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, gap: 10 },
  dockGlass: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  field: { borderRadius: FIELD / 2 },
  fieldRow: { height: FIELD, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18 },
  input: { flex: 1, height: FIELD, fontFamily: font.body, fontSize: 16, color: color.ink },
});
