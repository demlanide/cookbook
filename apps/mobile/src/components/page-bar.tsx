import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/glass';
import { SystemButton } from '@/components/system-button';
import { color, font } from '@/theme';

const BUTTONS = 48;
/** Where a page's content starts, below the safe area, to clear the bar's buttons. */
export const PAGE_BAR = BUTTONS + 20;

/** White behind the clock and the battery, melting into the page, so what's scrolled never runs through them. */
export function TopFade({ below = 14 }: { below?: number }) {
  const { top } = useSafeAreaInsets();
  return <View pointerEvents="none" style={[styles.fade, { height: top + below }]} />;
}

/**
 * The top of every page opened over the tabs: the system's back button, pinned, with the page
 * scrolling under it. Rendered after the scroll. Over a photo there's no fade until it has gone.
 */
export function PageBar({
  label = 'Back',
  onBack = () => router.back(),
  center,
  right,
  fade = true,
}: {
  label?: string;
  onBack?: () => void;
  center?: ReactNode;
  right?: ReactNode;
  fade?: boolean;
}) {
  const { top } = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={styles.bar}>
      {fade && <TopFade below={BUTTONS + 18} />}
      <View pointerEvents="box-none" style={[styles.row, { marginTop: top + 4 }]}>
        <SystemButton kind="back" label={label} onPress={onBack} />
        {center}
        <View style={styles.right}>{right}</View>
      </View>
    </View>
  );
}

/** A bar button with words, on the same glass. */
export function PagePill({
  label,
  icon,
  a11y,
  role = 'button',
  onPress,
}: {
  label: string;
  icon?: ReactNode;
  a11y?: string;
  role?: 'button' | 'link';
  onPress: () => void;
}) {
  return (
    <Glass style={styles.pill}>
      <Pressable accessibilityRole={role} accessibilityLabel={a11y ?? label} onPress={onPress} style={styles.pillIn}>
        {icon}
        <Text style={styles.pillText}>{label}</Text>
      </Pressable>
    </Glass>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', top: 0, left: 0, right: 0 },
  fade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundImage:
      'linear-gradient(to bottom, #FFFFFF 0%, #FFFFFF 55%, rgba(255,255,255,0.86) 70%, rgba(255,255,255,0.4) 87%, rgba(255,255,255,0) 100%)',
  },
  row: {
    height: BUTTONS,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  right: { minWidth: BUTTONS, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  pill: { height: 44, borderRadius: 22 },
  pillIn: { flex: 1, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 6 },
  pillText: { fontFamily: font.medium, fontSize: 14, color: color.ink },
});
