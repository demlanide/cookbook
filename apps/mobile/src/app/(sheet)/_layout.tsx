import { Stack } from 'expo-router';

import { sheetScreen } from '@/components/modal';

/**
 * Everything that opens as a modal lives in this one sheet. What one of them leads to slides in
 * beside it, with a way back, so a modal never opens on top of a modal.
 */
export default function SheetLayout() {
  return <Stack screenOptions={sheetScreen} />;
}
