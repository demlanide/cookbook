import { Stack } from 'expo-router';

import { BesideStrip } from '@/components/beside-strip';
import { color } from '@/theme';

export default function OnboardingLayout() {
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}
      screenLayout={({ children }) => <BesideStrip>{children}</BesideStrip>}
    />
  );
}
