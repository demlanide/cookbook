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
import { color, font, type } from '@/theme';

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

  const fields: [keyof BodyStats, string, string, number, number][] = [
    ['age', 'Age', '', 14, 99],
    ['heightCm', 'Height', 'cm', 120, 220],
    ['weightKg', 'Weight', 'kg', 35, 250],
  ];

  return (
    <OnboardingStep
      step={2}
      editing={editing}
      onSkip={next}
      action={tracking ? `Set ${kcal.toLocaleString('en-US')} kcal a day` : editing ? 'Save' : 'Continue'}
      onAction={async () => {
        const on = tracking && (await health.ensure());
        await saveSettings(db, on ? { tracking: true, body, kcalGoal: kcal } : { tracking: false });
        next();
      }}
    >
      <Display size={36}>
        Track <Italic>calories?</Italic>
      </Display>

      <View accessibilityRole="radiogroup" accessibilityLabel="Calorie tracking" style={{ gap: 8 }}>
        {(
          [
            [true, 'Yes, set a daily goal', 'Meals shows what is left for the day'],
            [false, 'No, just recipes', 'You still see calories on every recipe'],
          ] as const
        ).map(([value, label, note]) => {
          const on = tracking === value;
          return (
            <Pressable
              key={label}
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
                <Text style={type.bodyMedium}>{label}</Text>
                <Text style={type.small}>{note}</Text>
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

      {tracking && (
        <View style={{ gap: 14 }}>
          <Segmented<GoalKind>
            label="Goal"
            options={[
              ['lose', 'Lose'],
              ['maintain', 'Maintain'],
              ['gain', 'Gain'],
            ]}
            value={body.goal}
            onChange={(goal) => set({ goal })}
          />
          <View>
            {fields.map(([key, label, unit, min, max]) => {
              const v = body[key] as number;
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
                  <Text style={type.body}>{label}</Text>
                  <Stepper
                    value={unit ? `${v} ${unit}` : String(v)}
                    onLess={() => set({ [key]: Math.max(min, v - 1) })}
                    onMore={() => set({ [key]: Math.min(max, v + 1) })}
                    lessLabel={`Lower ${label.toLowerCase()}`}
                    moreLabel={`Raise ${label.toLowerCase()}`}
                  />
                </View>
              );
            })}
          </View>
          <View style={{ gap: 8 }}>
            <Text style={type.small}>Sex, for the formula</Text>
            <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(
                [
                  ['female', 'Female'],
                  ['male', 'Male'],
                  ['unspecified', 'Prefer not to say'],
                ] as [Sex, string][]
              ).map(([v, l]) => (
                <Chip key={v} label={l} selected={body.sex === v} onPress={() => set({ sex: v })} />
              ))}
            </View>
          </View>
          <View style={{ gap: 8 }}>
            <Text style={type.small}>Activity</Text>
            <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(
                [
                  ['low', 'Low'],
                  ['light', 'Light'],
                  ['moderate', 'Moderate'],
                  ['high', 'High'],
                ] as [Activity, string][]
              ).map(([v, l]) => (
                <Chip key={v} label={l} selected={body.activity === v} onPress={() => set({ activity: v })} />
              ))}
            </View>
          </View>
          <View style={{ padding: 16, borderRadius: 20, backgroundColor: color.surface, gap: 4 }}>
            <Eyebrow>Your daily goal</Eyebrow>
            <Text
              accessibilityLiveRegion="polite"
              style={{ fontFamily: font.display, fontSize: 40, lineHeight: 48, color: color.ink }}
            >
              {kcal.toLocaleString('en-US')} <Text style={{ fontFamily: font.body, fontSize: 15 }}>kcal</Text>
            </Text>
            <Text style={[type.small, { lineHeight: 17 }]}>
              An estimate from the Mifflin–St Jeor formula, not medical advice. Fine-tune it in Profile. Not sure what
              goal is right for you? Ask a doctor or registered dietitian.
            </Text>
          </View>
        </View>
      )}
      {health.sheet}
    </OnboardingStep>
  );
}
