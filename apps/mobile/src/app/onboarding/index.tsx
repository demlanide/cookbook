import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Alert, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppleButton } from '@/components/apple-button';
import { GoogleButton } from '@/components/google-button';
import { NumberedList } from '@/components/onboarding';
import { Display, Eyebrow, Italic, SecondaryButton } from '@/components/ui';
import { rich, t } from '@/i18n';
import { signInWithApple, signInWithGoogle } from '@/lib/account';
import { useCompact, useScreen, useTop } from '@/lib/screen';
import { color, space, type } from '@/theme';
import { Line } from '@/components/line';

const ARCH = {
  borderTopLeftRadius: 120,
  borderTopRightRadius: 120,
  borderBottomLeftRadius: 12,
  borderBottomRightRadius: 12,
};

/** First launch: sign in to back up and sync, or keep everything on this iPhone. */
export default function WelcomeScreen() {
  const insets = useSafeAreaInsets();
  const safeTop = useTop();
  const db = useSQLiteContext();
  // On a short screen the arches shrink and the text scrolls, so the buttons never cover it.
  const compact = useCompact();
  const { pages, page } = useScreen();
  // Full-size arches only on the tallest phones; the rest shrink them so all three points show.
  const { height } = useWindowDimensions();
  const k = pages ? 1.6 : compact ? 0.5 : height >= 920 ? 1 : 0.72;
  const signIn = (how: typeof signInWithApple) => async () => {
    try {
      if (await how(db)) router.push('/onboarding/diet');
    } catch (err) {
      Alert.alert(t('Sign in didn’t work'), t((err as Error).message));
    }
  };
  const apple = signIn(signInWithApple);
  const google = signIn(signInWithGoogle);
  const arches = (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        flexDirection: 'row',
        gap: 10,
        paddingTop: safeTop + 20,
        paddingHorizontal: space.gutter,
        height: safeTop + 20 + 340 * k,
      }}
    >
      <View style={[ARCH, { flex: 1, height: 230 * k, marginTop: 40 * k, backgroundColor: '#D8B79A' }]} />
      <View style={[ARCH, { flex: 1, height: 270 * k, backgroundColor: '#C98F6B' }]} />
      <View style={[ARCH, { flex: 1, height: 230 * k, marginTop: 60 * k, backgroundColor: '#8E9A7E' }]} />
    </View>
  );
  const words = (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }} bounces={false}>
        {!pages && arches}
        <View
          style={{
            flex: 1,
            marginTop: pages ? 0 : -30,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            backgroundColor: color.bg,
            paddingTop: compact ? 20 : 28,
            paddingHorizontal: 24,
            paddingBottom: 12,
            gap: compact ? 12 : 18,
          }}
        >
          <Eyebrow>Dinner Shelf</Eyebrow>
          <Display fit size={compact ? 32 : 40}>
            {rich(t('Every recipe you save, *in one place*'), (s) => (
              <Italic>{s}</Italic>
            ))}
          </Display>
          <NumberedList
            items={[
              t('Save from TikTok, Instagram, YouTube or any site'),
              t('Cook step by step with timers'),
              t('Plan the week, get the grocery list'),
            ]}
          />
        </View>
      </ScrollView>
      <View style={{ paddingHorizontal: space.gutter, paddingBottom: Math.max(insets.bottom, 20) + 8, gap: 10 }}>
        <AppleButton onPress={apple} />
        <GoogleButton onPress={google} />
        <SecondaryButton
          label={t('Continue with email')}
          onPress={() => router.push({ pathname: '/account/email', params: { next: 'onboarding' } })}
          style={{ height: 56, borderRadius: 28, borderWidth: 1.5, borderColor: color.ink }}
        />
        <Pressable accessibilityRole="button" hitSlop={6} onPress={() => router.push('/onboarding/diet')}>
          <Line style={[type.link, { lineHeight: 32, textAlign: 'center' }]}>
            {Platform.OS === 'ios'
              ? t('Not now, keep recipes on this iPhone')
              : t('Not now, keep recipes on this phone')}
          </Line>
        </Pressable>
        <Text style={[type.small, { fontSize: 11, textAlign: 'center', lineHeight: 16 }]}>
          {t('An account backs up your recipes and syncs them across devices.')}
        </Text>
      </View>
    </View>
  );
  if (!pages) return words;
  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: color.bg }}>
      <View style={{ width: page, justifyContent: 'flex-end', paddingBottom: 40 }}>{arches}</View>
      {words}
    </View>
  );
}
