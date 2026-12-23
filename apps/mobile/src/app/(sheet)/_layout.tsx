import { Stack } from 'expo-router';
import { SafeAreaProvider, useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BesideStrip } from '@/components/beside-strip';
import { sheetScreen } from '@/components/modal';

/**
 * Everything that opens as a modal lives in this one sheet. What one of them leads to slides in
 * beside it, with a way back, so a modal never opens on top of a modal.
 */
export default function SheetLayout() {
  const frame = useSafeAreaFrame();
  const insets = useSafeAreaInsets();
  // Measured again for the sheet: on iPhone Duo it is narrower than the screen, and only sometimes
  // reaches the strip with the clock.
  return (
    <SafeAreaProvider initialMetrics={{ frame, insets }}>
      <Stack screenOptions={sheetScreen} screenLayout={({ children }) => <BesideStrip>{children}</BesideStrip>} />
    </SafeAreaProvider>
  );
}
