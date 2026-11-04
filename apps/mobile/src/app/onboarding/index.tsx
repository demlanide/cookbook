import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NumberedList } from '@/components/onboarding';
import { Display, Eyebrow, Italic, PrimaryButton } from '@/components/ui';
import { color, space, type } from '@/theme';

const ARCH = {
  borderTopLeftRadius: 120,
  borderTopRightRadius: 120,
  borderBottomLeftRadius: 12,
  borderBottomRightRadius: 12,
};

/** First launch. Sign in with Apple or email arrives with accounts; until then recipes live on this iPhone. */
export default function WelcomeScreen() {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{
          flexDirection: 'row',
          gap: 10,
          paddingTop: insets.top + 20,
          paddingHorizontal: space.gutter,
          height: 360,
        }}
      >
        <View style={[ARCH, { flex: 1, height: 230, marginTop: 40, backgroundColor: '#D8B79A' }]} />
        <View style={[ARCH, { flex: 1, height: 270, backgroundColor: '#C98F6B' }]} />
        <View style={[ARCH, { flex: 1, height: 230, marginTop: 60, backgroundColor: '#8E9A7E' }]} />
      </View>
      <View
        style={{
          flex: 1,
          marginTop: -30,
          borderTopLeftRadius: 28,
          borderTopRightRadius: 28,
          backgroundColor: color.bg,
          paddingTop: 28,
          paddingHorizontal: 24,
          gap: 18,
        }}
      >
        <Eyebrow>Ladle</Eyebrow>
        <Display size={40}>
          Every recipe you save, <Italic>in one place</Italic>
        </Display>
        <NumberedList
          items={[
            'Save from TikTok, Instagram, YouTube or any site',
            'Cook step by step with timers',
            'Plan the week, get the grocery list',
          ]}
        />
      </View>
      <View style={{ paddingHorizontal: space.gutter, paddingBottom: Math.max(insets.bottom, 20) + 8, gap: 10 }}>
        <PrimaryButton label="Get started" onPress={() => router.push('/onboarding/diet')} />
        <Text style={[type.small, { fontSize: 11, textAlign: 'center', lineHeight: 16 }]}>
          Your recipes are saved on this iPhone.
        </Text>
      </View>
    </View>
  );
}
