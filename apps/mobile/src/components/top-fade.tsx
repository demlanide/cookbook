import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * White behind the clock and the battery, melting into the page, so what's scrolled never runs through them.
 */
export function TopFade({ below }: { below?: number }) {
  const { top } = useSafeAreaInsets();
  // Nothing up there: iPhone Duo has them down the side, and a sheet starts below them. Buttons still need it.
  if (top === 0 && below === undefined) return null;
  return <View pointerEvents="none" style={[styles.fade, { height: top + (below ?? 14) }]} />;
}

const styles = StyleSheet.create({
  fade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundImage:
      'linear-gradient(to bottom, #FFFFFF 0%, #FFFFFF 55%, rgba(255,255,255,0.86) 70%, rgba(255,255,255,0.4) 87%, rgba(255,255,255,0) 100%)',
  },
});
