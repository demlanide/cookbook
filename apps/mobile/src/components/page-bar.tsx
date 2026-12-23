import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glass } from '@/components/glass';
import { SystemButton, type SystemButtonProps } from '@/components/system-button';
import { TopFade } from '@/components/top-fade';
import { t } from '@/i18n';
import { STRIP_EDGE, useScreen, useTop } from '@/lib/screen';
import { color, font } from '@/theme';
import { Line } from './line';

const BUTTONS = 48;
const PAGE_BAR = BUTTONS + 20;

/** Where a page's content starts, to clear the bar. With the buttons down the side, that's near the top. */
export function usePageTop() {
  const top = useTop();
  return useScreen().side ? top + 12 : top + PAGE_BAR;
}

/**
 * The top of every page opened over the tabs: the system's back button, pinned, with the page
 * scrolling under it. Rendered after the scroll. Over a photo (`fade` off) only the clock and the
 * battery get the white, and the buttons get it too once the photo has gone.
 */
export function PageBar({
  label = t('Back'),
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
  const { top: clock } = useSafeAreaInsets();
  const top = useTop();
  const { side, strip, stripTop } = useScreen();
  if (side)
    return (
      <View
        pointerEvents="box-none"
        style={[styles.strip, { [side]: STRIP_EDGE - strip, width: strip - STRIP_EDGE, top: stripTop }]}
      >
        <SystemButton kind="back" label={label} onPress={onBack} />
        {right}
        {center}
      </View>
    );
  return (
    <View pointerEvents="box-none" style={styles.bar}>
      <TopFade below={fade ? top - clock + BUTTONS + 18 : undefined} />
      <View pointerEvents="box-none" style={[styles.row, { marginTop: top + 4 }]}>
        <SystemButton kind="back" label={label} onPress={onBack} />
        {center}
        <View style={styles.right}>{right}</View>
      </View>
    </View>
  );
}

/** A bar button with words, on the same glass. In the strip beside the page words don't fit: there it is its symbol. */
export function PagePill({
  label,
  kind,
  icon,
  a11y,
  role = 'button',
  onPress,
}: {
  label: string;
  /** Its symbol in the strip. Without one the page finds it another place there. */
  kind?: SystemButtonProps['kind'];
  icon?: ReactNode;
  a11y?: string;
  role?: 'button' | 'link';
  onPress: () => void;
}) {
  const { side } = useScreen();
  if (side && kind) return <SystemButton kind={kind} label={a11y ?? label} onPress={onPress} />;
  return (
    <Glass style={styles.pill}>
      <Pressable accessibilityRole={role} accessibilityLabel={a11y ?? label} onPress={onPress} style={styles.pillIn}>
        {icon}
        <Line style={styles.pillText}>{label}</Line>
      </Pressable>
    </Glass>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', top: 0, left: 0, right: 0 },
  strip: { position: 'absolute', alignItems: 'center', gap: 10 },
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
