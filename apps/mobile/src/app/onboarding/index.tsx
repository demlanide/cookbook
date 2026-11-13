import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Alert, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppleButton } from '@/components/apple-button';
import { GoogleButton } from '@/components/google-button';
import { NumberedList } from '@/components/onboarding';
import { Display, Eyebrow, Italic, SecondaryButton } from '@/components/ui';
import { signInWithApple, signInWithGoogle } from '@/lib/account';
import { PHONE } from '@/lib/format';
import { color, space, type } from '@/theme';

const ARCH = {
  borderTopLeftRadius: 120,
  borderTopRightRadius: 120,
  borderBottomLeftRadius: 12,
  borderBottomRightRadius: 12,
};

/** First launch: sign in to back up and sync, or keep everything on this iPhone. */
export default function WelcomeScreen() {
  const insets = useSafeAreaInsets();
  const db = useSQLiteContext();
  const signIn = (how: typeof signInWithApple) => async () => {
    try {
      if (await how(db)) router.push('/onboarding/diet');
    } catch (err) {
      Alert.alert('Sign in didn’t work', (err as Error).message);
    }
  };
  const apple = signIn(signInWithApple);
  const google = signIn(signInWithGoogle);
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
        <Eyebrow>Dinner Shelf</Eyebrow>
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
        <AppleButton onPress={apple} />
        <GoogleButton onPress={google} />
        <SecondaryButton
          label="Continue with email"
          onPress={() => router.push({ pathname: '/account/email', params: { next: 'onboarding' } })}
          style={{ height: 56, borderRadius: 28, borderWidth: 1.5, borderColor: color.ink }}
        />
        <Pressable accessibilityRole="button" hitSlop={6} onPress={() => router.push('/onboarding/diet')}>
          <Text style={[type.link, { lineHeight: 32, textAlign: 'center' }]}>Not now, keep recipes on this {PHONE}</Text>
        </Pressable>
        <Text style={[type.small, { fontSize: 11, textAlign: 'center', lineHeight: 16 }]}>
          An account backs up your recipes and syncs them across devices.
        </Text>
      </View>
    </View>
  );
}
