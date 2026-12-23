import type { ReactElement } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * iPhone Duo keeps the clock and the camera in a strip down the side: pages stay clear of it, and the
 * tabs and the page's buttons go into it. Nothing on every other iPhone. Reads the insets itself:
 * the stack doesn't restyle pages already open when the phone is turned, folded or unfolded.
 */
export function BesideStrip({ children }: { children: ReactElement }) {
  const { left, right } = useSafeAreaInsets();
  return <View style={{ flex: 1, paddingLeft: left, paddingRight: right }}>{children}</View>;
}
