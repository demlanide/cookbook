import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { ALLERGENS, ALLERGEN_LABEL, DIETS, DIET_LABEL, type Allergen, type Diet } from '@dinnershelf/shared';

import { DietWarning } from '@/components/diet-warning';
import { OnboardingStep } from '@/components/onboarding';
import { Chip, Display, Italic } from '@/components/ui';
import { getSettings, saveSettings, type Settings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { commas, rich, t } from '@/i18n';
import { color, font, type } from '@/theme';
import { Line } from '@/components/line';

export default function DietScreen() {
  const settings = useDbQuery(getSettings, []);
  if (!settings) return null;
  return <DietForm settings={settings} />;
}

function DietForm({ settings }: { settings: Settings }) {
  const db = useSQLiteContext();
  const editing = useLocalSearchParams<{ edit?: string }>().edit === '1';
  const [diets, setDiets] = useState<Diet[]>(settings.diets);
  const [allergies, setAllergies] = useState<Allergen[]>(settings.allergies);
  const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  const next = () => (editing ? router.back() : router.push('/onboarding/goal'));

  return (
    <OnboardingStep
      step={1}
      editing={editing}
      onSkip={next}
      action={editing ? t('Save') : t('Continue')}
      onAction={async () => {
        await saveSettings(db, { diets, allergies });
        next();
      }}
      intro={
        <>
          <Display fit size={36}>
            {rich(t('How do *you eat?*'), (s) => (
              <Italic>{s}</Italic>
            ))}
          </Display>
          <Text style={[type.body, { fontSize: 14, lineHeight: 21, color: color.muted }]}>
            {t(
              'We flag saved recipes that don’t fit and warn you in cook mode. You can change it any time in Profile.',
            )}
          </Text>
        </>
      }
    >
      <View style={{ gap: 10 }}>
        <Line style={heading}>{t('Diet')}</Line>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Chip label={t('Anything')} selected={diets.length === 0} onPress={() => setDiets([])} />
          {DIETS.map((d) => (
            <Chip
              key={d}
              label={t(DIET_LABEL[d])}
              selected={diets.includes(d)}
              onPress={() => setDiets(toggle(diets, d))}
            />
          ))}
        </View>
      </View>

      <View style={{ gap: 10 }}>
        <Line style={heading}>{t('Allergies & avoid')}</Line>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {ALLERGENS.map((a) => (
            <Chip
              key={a}
              label={t(ALLERGEN_LABEL[a])}
              selected={allergies.includes(a)}
              onPress={() => setAllergies(toggle(allergies, a))}
            />
          ))}
        </View>
      </View>

      {allergies.length > 0 && (
        <DietWarning
          title={t(
            'Recipes with {allergens} get a warning on the recipe and in cook mode. Always check labels yourself.',
            { allergens: commas(allergies.map((a) => t(ALLERGEN_LABEL[a].toLowerCase()))) },
          )}
        />
      )}
    </OnboardingStep>
  );
}

const heading = { fontFamily: font.display, fontSize: 22, color: color.ink } as const;
