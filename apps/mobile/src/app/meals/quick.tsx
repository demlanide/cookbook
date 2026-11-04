import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MEAL_SLOTS, SLOT_LABEL, dayKey, parseDay, shortDate, slotForTime, type MealSlot } from '@ladle/shared';

import { Display, Eyebrow, Italic, PrimaryButton, Segmented } from '@/components/ui';
import { listMeals, quickAdd, recentQuickAdds } from '@/db/meals';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { color, font, space, type } from '@/theme';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const grams = (s: string) => (s.trim() && Number.isFinite(Number(s)) ? Math.max(0, Number(s)) : null);

/** Log something that isn't a saved recipe: a coffee, a snack, dinner out. */
export default function QuickAddScreen() {
  const params = useLocalSearchParams<{ day?: string; slot?: MealSlot }>();
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const [day] = useState(() => params.day ?? dayKey(new Date()));
  const [slot, setSlot] = useState<MealSlot>(() => params.slot ?? slotForTime(new Date()));
  const [name, setName] = useState('');
  const [kcal, setKcal] = useState(0);
  const [kcalText, setKcalText] = useState<string | null>(null);
  const [macros, setMacros] = useState({ protein: '', carbs: '', fat: '' });
  const [saving, setSaving] = useState(false);
  const recent = useDbQuery(recentQuickAdds, []) ?? [];
  const meals = useDbQuery((d) => listMeals(d, day, day), [day]);
  const settings = useDbQuery(getSettings, []);

  const isToday = day === dayKey(new Date());
  const eaten = (meals ?? []).filter((m) => m.logged).reduce((s, m) => s + (m.kcal ?? 0), 0);
  const canAdd = name.trim().length > 0 && kcal > 0 && !saving;

  const save = async () => {
    setSaving(true);
    try {
      await quickAdd(db, {
        day,
        slot,
        title: name.trim(),
        kcal,
        protein: grams(macros.protein),
        carbs: grams(macros.carbs),
        fat: grams(macros.fat),
      });
      router.back();
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8}>
            <Text style={[type.link, { fontSize: 15 }]}>Cancel</Text>
          </Pressable>
          <Eyebrow>
            {isToday ? 'Today · ' : ''}
            {shortDate(parseDay(day))}
          </Eyebrow>
          <View style={{ width: 52 }} />
        </View>

        <Display size={36}>
          Quick <Italic>add</Italic>
        </Display>

        <Segmented label="Meal" options={MEAL_SLOTS.map((s) => [s, SLOT_LABEL[s]])} value={slot} onChange={setSlot} />

        <View style={{ gap: 6 }}>
          <Eyebrow>What was it</Eyebrow>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Coffee, snack, dinner out…"
            placeholderTextColor={color.muted}
            accessibilityLabel="What was it"
            style={styles.input}
            returnKeyType="next"
          />
        </View>

        <View style={styles.kcalCard}>
          <View style={{ flex: 1 }}>
            <Eyebrow>Calories</Eyebrow>
            <TextInput
              value={kcalText ?? String(kcal)}
              onChangeText={(t) => {
                const digits = t.replace(/\D/g, '').slice(0, 5);
                setKcalText(digits);
                setKcal(Number(digits) || 0);
              }}
              onBlur={() => setKcalText(null)}
              keyboardType="number-pad"
              accessibilityLabel="Calories"
              style={styles.kcalInput}
              selectTextOnFocus
            />
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Minus 50 kcal"
              onPress={() => {
                setKcal(Math.max(0, kcal - 50));
                setKcalText(null);
              }}
              style={styles.kcalBtn}
            >
              <Text style={styles.kcalBtnText}>−50</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Plus 50 kcal"
              onPress={() => {
                setKcal(kcal + 50);
                setKcalText(null);
              }}
              style={styles.kcalBtn}
            >
              <Text style={styles.kcalBtnText}>+50</Text>
            </Pressable>
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(
            [
              ['protein', 'Protein, g'],
              ['carbs', 'Carbs, g'],
              ['fat', 'Fat, g'],
            ] as const
          ).map(([k, label]) => (
            <View key={k} style={{ flex: 1, gap: 4 }}>
              <Text style={type.small}>{label}</Text>
              <TextInput
                value={macros[k]}
                onChangeText={(t) => setMacros({ ...macros, [k]: t.replace(/[^\d.]/g, '') })}
                placeholder="optional"
                placeholderTextColor={color.borderStrong}
                keyboardType="decimal-pad"
                accessibilityLabel={label}
                style={styles.macroInput}
              />
            </View>
          ))}
        </View>

        {recent.length > 0 && (
          <View style={{ gap: 8 }}>
            <Eyebrow>Recent</Eyebrow>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {recent.map((r) => (
                <Pressable
                  key={r.title}
                  accessibilityRole="button"
                  onPress={() => {
                    setName(r.title);
                    setKcal(Math.round(r.kcal));
                    setKcalText(null);
                  }}
                  style={styles.recent}
                >
                  <Text style={styles.recentText}>
                    {r.title} · {Math.round(r.kcal)}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 20) + 8 }]}>
        {settings?.tracking && (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={[type.small, { fontSize: 13 }]}>{isToday ? 'Today' : 'That day'} after adding</Text>
            <Text style={[type.small, { fontSize: 13 }]}>
              <Text style={{ color: color.ink, fontFamily: font.semibold }}>{fmt(eaten + kcal)}</Text> /{' '}
              {fmt(settings.kcalGoal)} kcal
            </Text>
          </View>
        )}
        <PrimaryButton
          label={`Add to ${SLOT_LABEL[slot]}`}
          onPress={save}
          disabled={!canAdd}
          style={!canAdd && { opacity: 0.4 }}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: space.gutter, paddingTop: 14, paddingBottom: 24, gap: 16 },
  header: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  input: {
    height: 50,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: color.border,
    fontFamily: font.body,
    fontSize: 16,
    color: color.ink,
  },
  kcalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: color.ink,
  },
  kcalInput: {
    fontFamily: font.display,
    fontSize: 40,
    height: 58,
    paddingTop: 8,
    paddingBottom: 0,
    paddingHorizontal: 0,
    color: color.ink,
  },
  kcalBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: color.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kcalBtnText: { fontFamily: font.semibold, fontSize: 13, color: color.ink },
  macroInput: {
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: color.border,
    fontFamily: font.body,
    fontSize: 15,
    color: color.ink,
  },
  recent: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: color.border,
    justifyContent: 'center',
  },
  recentText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  footer: { paddingHorizontal: space.gutter, paddingTop: 10, gap: 10 },
});
