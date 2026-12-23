import type { ReactElement } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider, useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * iPhone Duo keeps the clock and the camera in a strip down the side: pages stay clear of it, and the
 * tabs and the page's buttons go into it. Nothing on every other iPhone. Reads the insets itself:
 * the stack doesn't restyle pages already open when the phone is turned, folded or unfolded.
 */
export function BesideStrip({ children }: { children: ReactElement }) {
  const { left, right } = useSafeAreaInsets();
  return <View style={{ flex: 1, paddingLeft: left, paddingRight: right }}>{children}</View>;
}

/**
 * For what opens over the app: a sheet, or a page on the whole screen. It is measured by itself. A
 * sheet is narrower than the screen and only sometimes reaches the strip; and under a full-screen page
 * iOS stops laying out the app, so its sizes would stay as they were before the phone was folded.
 */
export function Measured({ children }: { children: ReactElement }) {
  const frame = useSafeAreaFrame();
  const insets = useSafeAreaInsets();
  return <SafeAreaProvider initialMetrics={{ frame, insets }}>{children}</SafeAreaProvider>;
}
