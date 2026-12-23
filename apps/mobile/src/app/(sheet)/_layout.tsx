import { Stack } from 'expo-router';

import { BesideStrip, Measured } from '@/components/beside-strip';
import { sheetScreen } from '@/components/modal';

/**
 * Everything that opens as a modal lives in this one sheet. What one of them leads to slides in
 * beside it, with a way back, so a modal never opens on top of a modal.
 */
export default function SheetLayout() {
  return (
    <Measured>
      <Stack screenOptions={sheetScreen} screenLayout={({ children }) => <BesideStrip>{children}</BesideStrip>} />
    </Measured>
  );
}
