import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ALLERGEN_LABEL, DIET_LABEL, MACRO_SPLIT_LABEL, clampGoal, macroGoals, type MacroSplit } from '@ladle/shared';

import { ChevronLeft, ChevronRight } from '@/components/icons';
import { Chip, CircleButton, Display, Eyebrow, Italic, Stepper, SwitchRow } from '@/components/ui';
import { listCollections, listRecipes } from '@/db/repo';
import { getSettings, saveSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { plural } from '@/lib/format';
import { color, font, space, type } from '@/theme';

export default function ProfileScreen() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const settings = useDbQuery(getSettings, []);
  const recipes = useDbQuery(listRecipes, []);
  const collections = useDbQuery(listCollections, []);
  if (!settings || !recipes || !collections) return <View style={styles.screen} />;

  const cooked = recipes.reduce((s, r) => s + r.cookedCount, 0);
  const m = macroGoals(settings.kcalGoal, settings.macroSplit);
  const diet = [
    ...settings.diets.map((d) => DIET_LABEL[d]),
    ...settings.allergies.map((a) => `No ${ALLERGEN_LABEL[a].toLowerCase()}`),
  ];

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{
        paddingTop: insets.top + 8,
        paddingBottom: insets.bottom + 40,
        paddingHorizontal: space.gutter,
        gap: 22,
      }}
    >
      <View style={styles.header}>
        <CircleButton onPress={() => router.back()} accessibilityLabel="Back to library">
          <ChevronLeft />
        </CircleButton>
        <Eyebrow>Profile</Eyebrow>
        <View style={{ width: 44 }} />
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <View style={styles.avatar} accessibilityElementsHidden>
          <Text style={{ fontFamily: font.displayItalic, fontSize: 30, color: color.onInk }}>L</Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Display size={30}>
            Your <Italic>kitchen</Italic>
          </Display>
          <Text style={type.small}>
            {plural(recipes.length, 'recipe')} · {plural(collections.length, 'collection')} · {cooked} cooked
          </Text>
        </View>
      </View>

      <View style={{ gap: 12 }}>
        <Display size={22}>
          Daily <Italic>goals</Italic>
        </Display>
        <SwitchRow
          title="Track calories"
          note={settings.tracking ? 'Meals shows what is left for the day' : 'Calories still show on every recipe'}
          value={settings.tracking}
          onChange={(tracking) => saveSettings(db, { tracking })}
        />
        {settings.tracking && (
          <>
            <View style={styles.row}>
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={type.bodyMedium}>Calories</Text>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={6}
                  onPress={() => router.push('/onboarding/goal?edit=1')}
                >
                  <Text style={[type.link, { fontSize: 12, color: color.muted }]}>Recalculate from body stats</Text>
                </Pressable>
              </View>
              <Stepper
                value={settings.kcalGoal.toLocaleString('en-US')}
                onLess={() => saveSettings(db, { kcalGoal: clampGoal(settings.kcalGoal - 50) })}
                onMore={() => saveSettings(db, { kcalGoal: clampGoal(settings.kcalGoal + 50) })}
                lessLabel="Lower calorie goal"
                moreLabel="Raise calorie goal"
              />
            </View>
            <View style={{ gap: 8 }}>
              <Text style={type.small}>Macro split</Text>
              <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {(Object.keys(MACRO_SPLIT_LABEL) as MacroSplit[]).map((k) => (
                  <Chip
                    key={k}
                    label={MACRO_SPLIT_LABEL[k]}
                    size={40}
                    selected={settings.macroSplit === k}
                    onPress={() => saveSettings(db, { macroSplit: k })}
                  />
                ))}
              </View>
              <Text style={type.small}>
                Protein {m.protein} g · Carbs {m.carbs} g · Fat {m.fat} g
              </Text>
            </View>
          </>
        )}
      </View>

      <View style={{ gap: 4 }}>
        <Display size={22}>Preferences</Display>
        <LinkRow
          title="Diet & allergies"
          note={diet.length ? diet.join(', ') : 'Anything, no allergies'}
          onPress={() => router.push('/onboarding/diet?edit=1')}
        />
        <LinkRow
          title="Save from other apps"
          note="How to use Save to Ladle in the Share menu"
          onPress={() => router.push('/onboarding/share?edit=1')}
        />
        <LinkRow
          title="Always at home"
          note={settings.staples.length ? settings.staples.join(', ') : 'Nothing skipped on grocery lists'}
          onPress={() => router.navigate('/groceries')}
        />
      </View>
    </ScrollView>
  );
}

function LinkRow({ title, note, onPress }: { title: string; note: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.linkRow}>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={type.bodyMedium}>{title}</Text>
        <Text style={type.small} numberOfLines={2}>
          {note}
        </Text>
      </View>
      <ChevronRight size={16} color={color.borderStrong} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  header: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
});
