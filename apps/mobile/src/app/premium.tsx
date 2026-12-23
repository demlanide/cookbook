import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Check, ChevronRight } from '@/components/icons';
import { Display, Eyebrow, Italic, PrimaryButton } from '@/components/ui';
import { rich, t } from '@/i18n';
import { openManageSubscription } from '@/lib/billing';
import { fetchPlan, shortDay } from '@/lib/plan';
import { useNarrow, useScreen, useTop } from '@/lib/screen';
import { color, font, space, type } from '@/theme';
import { Line } from '@/components/line';

/** After checkout: what happens when, and a few things to try first. */
export default function PremiumStartedScreen() {
  const { trialEnd, price } = useLocalSearchParams<{ trialEnd?: string; price?: string }>();
  const insets = useSafeAreaInsets();
  const safeTop = useTop();
  const narrow = useNarrow();
  const { pages, page } = useScreen();
  const trial = !!trialEnd;
  const steps: [string, string][] = trial
    ? [
        [`${t('Today')} · ${shortDay(new Date().toISOString())}`, t('Everything unlocked')],
        [
          shortDay(new Date(Date.parse(trialEnd!) - 2 * 86_400_000).toISOString()),
          t('We remind you before the trial ends'),
        ],
        [shortDay(trialEnd!), t('{price} for 1 year, unless you cancel', { price: price ?? '' })],
      ]
    : [[`${t('Today')} · ${shortDay(new Date().toISOString())}`, t('Unlimited AI is on')]];
  const tryFirst: [string, () => void][] = [
    [t('Import from screenshots'), () => router.replace('/import')],
    [t('Plan this week in Meals'), () => router.navigate('/meals')],
    [t('Browse Discover'), () => router.navigate('/discover')],
  ];

  const intro = (
    <>
      <View style={styles.check}>
        <Check size={28} color={color.onInk} strokeWidth={2.4} />
      </View>
      <View style={{ gap: 8 }}>
        <Line style={[type.source, { fontSize: 11 }]}>{t('Dinner Shelf Premium')}</Line>
        <Display size={42}>
          {rich(trial ? t('Your free week *starts now*') : t('You’re *all set*'), (s) => (
            <Italic>{s}</Italic>
          ))}
        </Display>
      </View>
      <View accessibilityLabel={t('Trial timeline')}>
        {steps.map(([title, note], i) => (
          <View key={title} style={{ flexDirection: 'row', gap: 14 }}>
            <View style={{ alignItems: 'center' }}>
              <View
                style={[
                  styles.dot,
                  i === 0
                    ? { backgroundColor: color.ink }
                    : { borderWidth: 2, borderColor: i === 1 ? color.ink : color.borderStrong },
                ]}
              />
              {i < steps.length - 1 && <View style={{ flex: 1, width: 2, backgroundColor: color.border }} />}
            </View>
            <View style={{ paddingBottom: 18, gap: 2, marginTop: -3 }}>
              <Line style={{ fontFamily: font.semibold, fontSize: 15, color: color.ink }}>{title}</Line>
              <Text style={[type.small, { fontSize: 13 }]}>{note}</Text>
            </View>
          </View>
        ))}
      </View>
    </>
  );
  const first = (
    <View style={styles.try}>
      <Eyebrow>{t('Try first')}</Eyebrow>
      {tryFirst.map(([label, go]) => (
        <Pressable key={label} accessibilityRole="button" onPress={go} style={styles.tryRow}>
          <Line style={type.bodyMedium}>{label}</Line>
          <ChevronRight size={16} />
        </Pressable>
      ))}
    </View>
  );
  const buttons = (
    <>
      <PrimaryButton label={t('Start cooking')} onPress={() => router.dismissAll()} style={{ alignSelf: 'stretch' }} />
      <Pressable
        accessibilityRole="button"
        hitSlop={8}
        onPress={() =>
          fetchPlan()
            .then((plan) => openManageSubscription(plan?.provider))
            .catch(() => undefined)
        }
      >
        <Line style={type.link}>{t('Manage subscription')}</Line>
      </Pressable>
    </>
  );
  const bottom = Math.max(insets.bottom, 20) + 8;

  // Open wide: what happened and when on the left, where to go from here on the right.
  if (pages)
    return (
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: color.bg }}>
        <ScrollView
          style={{ flexGrow: 0, flexShrink: 0, width: page }}
          contentContainerStyle={[styles.half, { paddingTop: safeTop, paddingBottom: bottom }]}
        >
          {intro}
        </ScrollView>
        <View style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={[styles.half, { paddingTop: safeTop }]}>{first}</ScrollView>
          <View style={[styles.buttons, { paddingHorizontal: space.gutter, paddingTop: 12, paddingBottom: bottom }]}>
            {buttons}
          </View>
        </View>
      </View>
    );

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[
          { paddingTop: safeTop + 50, paddingHorizontal: 24, paddingBottom: 24, gap: 24 },
          narrow,
        ]}
      >
        {intro}
        {first}
      </ScrollView>
      <View style={[styles.buttons, { paddingHorizontal: 24, paddingBottom: bottom }, narrow]}>{buttons}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  half: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: space.gutter, gap: 24 },
  buttons: { gap: 12, alignItems: 'center' },
  check: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { width: 12, height: 12, borderRadius: 6 },
  try: { paddingVertical: 16, paddingHorizontal: 18, borderRadius: 22, backgroundColor: color.surface, gap: 10 },
  tryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 32 },
});
