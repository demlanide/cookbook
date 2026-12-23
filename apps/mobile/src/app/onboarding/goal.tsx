import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { dailyCalories, type Activity, type BodyStats, type GoalKind, type Sex } from '@dinnershelf/shared';

import { useHealthConsent } from '@/components/health-consent';
import { OnboardingStep } from '@/components/onboarding';
import { Chip, Display, Eyebrow, Italic, Segmented, Stepper } from '@/components/ui';
import { getSettings, saveSettings, type Settings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { num, rich, t } from '@/i18n';
import { color, font, type } from '@/theme';
import { Line } from '@/components/line';

const START: BodyStats = { sex: 'female', age: 32, heightCm: 168, weightKg: 64, activity: 'light', goal: 'maintain' };

export default function GoalScreen() {
  const settings = useDbQuery(getSettings, []);
  if (!settings) return null;
  return <GoalForm settings={settings} />;
}

function GoalForm({ settings }: { settings: Settings }) {
  const db = useSQLiteContext();
  const editing = useLocalSearchParams<{ edit?: string }>().edit === '1';
  const [tracking, setTracking] = useState(settings.tracking);
  const [body, setBody] = useState<BodyStats>(settings.body ?? START);
  const kcal = dailyCalories(body);
  const set = (patch: Partial<BodyStats>) => setBody({ ...body, ...patch });
  const next = () => (editing ? router.back() : router.push('/onboarding/share'));
  // Tracking keeps health-related data, so it asks first; "Not now" leaves it off.
  const health = useHealthConsent(settings);

  const fields = [
    {
      key: 'age',
      label: t('Age'),
      less: t('Lower age'),
      more: t('Raise age'),
      value: String(body.age),
      min: 14,
      max: 99,
    },
    {
      key: 'heightCm',
      label: t('Height'),
      less: t('Lower height'),
      more: t('Raise height'),
      value: t('{n} cm', { n: body.heightCm }),
      min: 120,
      max: 220,
    },
    {
      key: 'weightKg',
      label: t('Weight'),
      less: t('Lower weight'),
      more: t('Raise weight'),
      value: t('{n} kg', { n: body.weightKg }),
      min: 35,
      max: 250,
    },
  ] as const;

  return (
    <OnboardingStep
      step={2}
      editing={editing}
      onSkip={next}
      action={tracking ? t('Set {n} kcal a day', { n: num(kcal) }) : editing ? t('Save') : t('Continue')}
      onAction={async () => {
        const on = tracking && (await health.ensure());
        await saveSettings(db, on ? { tracking: true, body, kcalGoal: kcal } : { tracking: false });
        next();
      }}
      intro={
        <>
          <Display fit size={36}>
            {rich(t('Track *calories?*'), (s) => (
              <Italic>{s}</Italic>
            ))}
          </Display>

          <View accessibilityRole="radiogroup" accessibilityLabel={t('Calorie tracking')} style={{ gap: 8 }}>
            {(
              [
                [true, t('Yes, set a daily goal'), t('Meals shows what is left for the day')],
                [false, t('No, just recipes'), t('You still see calories on every recipe')],
              ] as const
            ).map(([value, label, note]) => {
              const on = tracking === value;
              return (
                <Pressable
                  key={String(value)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => setTracking(value)}
                  style={{
                    minHeight: 64,
                    paddingVertical: 10,
                    paddingHorizontal: 16,
                    borderRadius: 20,
                    borderWidth: on ? 1.5 : 1,
                    borderColor: on ? color.ink : color.border,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                  }}
                >
                  <View style={{ flex: 1, gap: 1 }}>
                    <Line style={type.bodyMedium}>{label}</Line>
                    <Line style={type.small}>{note}</Line>
                  </View>
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 11,
                      borderWidth: on ? 7 : 1.5,
                      borderColor: on ? color.ink : color.borderStrong,
                    }}
                  />
                </Pressable>
              );
            })}
          </View>
        </>
      }
    >
      {tracking && (
        <View style={{ gap: 14 }}>
          <Segmented<GoalKind>
            label={t('Goal')}
            options={[
              ['lose', t('Lose')],
              ['maintain', t('Maintain')],
              ['gain', t('Gain')],
            ]}
            value={body.goal}
            onChange={(goal) => set({ goal })}
          />
          <View>
            {fields.map(({ key, label, less, more, value, min, max }) => {
              const v = body[key];
              return (
                <View
                  key={key}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    minHeight: 56,
                    borderBottomWidth: 1,
                    borderBottomColor: color.line,
                  }}
                >
                  <Line style={type.body}>{label}</Line>
                  <Stepper
                    value={value}
                    onLess={() => set({ [key]: Math.max(min, v - 1) })}
                    onMore={() => set({ [key]: Math.min(max, v + 1) })}
                    lessLabel={less}
                    moreLabel={more}
                  />
                </View>
              );
            })}
          </View>
          <View style={{ gap: 8 }}>
            <Line style={type.small}>{t('Sex, for the formula')}</Line>
            <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(
                [
                  ['female', t('Female')],
                  ['male', t('Male')],
                  ['unspecified', t('Prefer not to say')],
                ] as [Sex, string][]
              ).map(([v, l]) => (
                <Chip key={v} label={l} selected={body.sex === v} onPress={() => set({ sex: v })} />
              ))}
            </View>
          </View>
          <View style={{ gap: 8 }}>
            <Line style={type.small}>{t('Activity')}</Line>
            <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(
                [
                  ['low', t('Low')],
                  ['light', t('Light')],
                  ['moderate', t('Moderate')],
                  ['high', t('High')],
                ] as [Activity, string][]
              ).map(([v, l]) => (
                <Chip key={v} label={l} selected={body.activity === v} onPress={() => set({ activity: v })} />
              ))}
            </View>
          </View>
          <View style={{ padding: 16, borderRadius: 20, backgroundColor: color.surface, gap: 4 }}>
            <Eyebrow>{t('Your daily goal')}</Eyebrow>
            <Line
              accessibilityLiveRegion="polite"
              style={{ fontFamily: font.display, fontSize: 40, lineHeight: 48, color: color.ink }}
            >
              {rich(t('{n} *kcal*', { n: num(kcal) }), (s) => (
                <Line style={{ fontFamily: font.body, fontSize: 15 }}>{s}</Line>
              ))}
            </Line>
            <Text style={[type.small, { lineHeight: 17 }]}>
              {t(
                'An estimate from the Mifflin–St Jeor formula, not medical advice. Fine-tune it in Profile. Not sure what goal is right for you? Ask a doctor or registered dietitian.',
              )}
            </Text>
          </View>
        </View>
      )}
      {health.sheet}
    </OnboardingStep>
  );
}
