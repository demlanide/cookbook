import { Stack } from 'expo-router';

import { BesideStrip, Measured } from '@/components/beside-strip';
import { color } from '@/theme';

export default function OnboardingLayout() {
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}
      screenLayout={({ children }) => (
        <Measured>
          <BesideStrip>{children}</BesideStrip>
        </Measured>
      )}
    />
  );
}
