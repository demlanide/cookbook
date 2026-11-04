import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Text, View } from 'react-native';

import { NumberedList, OnboardingStep } from '@/components/onboarding';
import { Display, Italic } from '@/components/ui';
import { saveSettings } from '@/db/settings';
import { color, font, type } from '@/theme';

/** How to save from other apps through the Share menu. Also reachable from Profile. */
export default function ShareHowToScreen() {
  const db = useSQLiteContext();
  const editing = useLocalSearchParams<{ edit?: string }>().edit === '1';

  return (
    <OnboardingStep
      step={3}
      editing={editing}
      action={editing ? 'Done' : 'Go to my library'}
      onAction={async () => {
        if (editing) return router.back();
        await saveSettings(db, { onboarded: true });
        router.replace('/');
      }}
    >
      <Display size={36}>
        Save from any app <Italic>in two taps</Italic>
      </Display>

      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ padding: 16, borderRadius: 24, backgroundColor: color.surface, gap: 12 }}
      >
        <Text style={type.small}>The Share menu in any app</Text>
        <View style={{ flexDirection: 'row', gap: 14 }}>
          {['Messages', 'Mail'].map((n) => (
            <ShareTile key={n} label={n} />
          ))}
          <View style={{ alignItems: 'center', gap: 6, width: 64 }}>
            <View
              style={{
                width: 56,
                height: 56,
                borderRadius: 14,
                backgroundColor: color.ink,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 2,
                borderColor: color.accent,
              }}
            >
              <Text style={{ fontFamily: font.displayItalic, fontSize: 21, color: color.onInk }}>DS</Text>
            </View>
            <Text style={{ fontFamily: font.semibold, fontSize: 11, color: color.ink, textAlign: 'center' }}>
              Save to Dinner Shelf
            </Text>
          </View>
          <ShareTile label="More" dots />
        </View>
      </View>

      <NumberedList
        divided
        items={[
          'On a recipe video or page, tap Share',
          'No Save to Dinner Shelf in the row? Tap More, then Edit, and turn it on',
          'Tap Save to Dinner Shelf. Screenshots work the same way',
        ]}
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
      <Text style={{ fontFamily: font.body, fontSize: 11, color: color.ink }}>{label}</Text>
    </View>
  );
}
