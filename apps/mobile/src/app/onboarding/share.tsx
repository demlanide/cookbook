import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Image, Platform, Text, View } from 'react-native';

import { NumberedList, OnboardingStep } from '@/components/onboarding';
import { Display, Italic } from '@/components/ui';
import { saveSettings } from '@/db/settings';
import { rich, t } from '@/i18n';
import { color, font, type } from '@/theme';
import { Line } from '@/components/line';

/** Android's Share menu lists apps, not actions, and has no Edit step. */
const ANDROID = Platform.OS === 'android';

/** How to save from other apps through the Share menu. Also reachable from Profile. */
export default function ShareHowToScreen() {
  const db = useSQLiteContext();
  const editing = useLocalSearchParams<{ edit?: string }>().edit === '1';

  return (
    <OnboardingStep
      step={3}
      editing={editing}
      action={editing ? t('Done') : t('Go to my library')}
      onAction={async () => {
        if (editing) return router.back();
        await saveSettings(db, { onboarded: true });
        router.replace('/');
      }}
      intro={
        <>
          <Display size={36}>
            {rich(t('Save from any app *in two taps*'), (s) => (
              <Italic>{s}</Italic>
            ))}
          </Display>

          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ padding: 16, borderRadius: 24, backgroundColor: color.surface, gap: 12 }}
          >
            <Line style={type.small}>{t('The Share menu in any app')}</Line>
            <View style={{ flexDirection: 'row', gap: 14 }}>
              {[t('Messages'), ANDROID ? 'Gmail' : t('Mail')].map((n, i) => (
                <ShareTile key={i} label={n} />
              ))}
              <View style={{ alignItems: 'center', gap: 6, width: 64 }}>
                <Image
                  source={require('../../../assets/images/icon.png')}
                  style={{ width: 56, height: 56, borderRadius: 14, borderWidth: 2, borderColor: color.accent }}
                />
                <Line style={{ fontFamily: font.semibold, fontSize: 11, color: color.ink, textAlign: 'center' }}>
                  {ANDROID ? 'Dinner Shelf' : t('Save to Dinner Shelf')}
                </Line>
              </View>
              {!ANDROID && <ShareTile label={t('More')} dots />}
            </View>
          </View>
        </>
      }
    >
      <NumberedList
        divided
        items={
          ANDROID
            ? [
                t('On a recipe video or page, tap Share'),
                t('Pick Dinner Shelf. Not in the first row? Scroll the list of apps'),
                t('The recipe opens in Dinner Shelf to save. Screenshots work the same way'),
              ]
            : [
                t('On a recipe video or page, tap Share'),
                t('No Save to Dinner Shelf in the row? Tap More, then Edit, and turn it on'),
                t('Tap Save to Dinner Shelf. Screenshots work the same way'),
              ]
        }
      />
    </OnboardingStep>
  );
}

function ShareTile({ label, dots }: { label: string; dots?: boolean }) {
  return (
    <View style={{ alignItems: 'center', gap: 6, width: 56 }}>
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: 14,
          backgroundColor: color.border,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {dots && <Text style={{ fontSize: 18, color: color.muted }}>···</Text>}
      </View>
      <Line style={{ fontFamily: font.body, fontSize: 11, color: color.ink }}>{label}</Line>
    </View>
  );
}
