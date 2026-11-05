import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  MEAL_SLOTS,
  SLOT_LABEL,
  WATER_GLASS_ML,
  dayKey,
  foodTotals,
  parseDay,
  shortDate,
  slotForTime,
  type FoodItem,
  type MealSlot,
} from '@ladle/shared';

import { Camera, Close, Drop } from '@/components/icons';
import { Display, Eyebrow, Italic, PrimaryButton, Segmented } from '@/components/ui';
import { listMeals, quickAdd, recentQuickAdds } from '@/db/meals';
import { getSettings, saveSettings, setWater } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { estimateFood } from '@/lib/api';
import { pickPhoto, takePhoto, toUploadJpeg, type PickedImage } from '@/lib/photos';
import { color, font, space, type } from '@/theme';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const grams = (s: string) => (s.trim() && Number.isFinite(Number(s)) ? Math.max(0, Number(s)) : null);
const MAX_PHOTOS = 3;

/**
 * Log something that isn't a saved recipe: a coffee, a snack, dinner out. Describe it or
 * snap the plate and we count it, like a calorie tracker; every number stays editable.
 */
export default function QuickAddScreen() {
  const params = useLocalSearchParams<{ day?: string; slot?: MealSlot }>();
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const [day] = useState(() => params.day ?? dayKey(new Date()));
  const [slot, setSlot] = useState<MealSlot>(() => params.slot ?? slotForTime(new Date()));
  const [describe, setDescribe] = useState('');
  const [photos, setPhotos] = useState<PickedImage[]>([]);
  const [items, setItems] = useState<FoodItem[]>([]);
  const [counting, setCounting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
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
  const canCount = (describe.trim().length > 0 || photos.length > 0) && !counting;

  /** Fills the form from the counted items; anything typed later still wins until the next count. */
  const applyItems = (next: FoodItem[], title?: string) => {
    setItems(next);
    const t = foodTotals(next);
    setKcal(t.kcal);
    setKcalText(null);
    setMacros({ protein: String(t.protein), carbs: String(t.carbs), fat: String(t.fat) });
    if (title !== undefined) setName(title);
  };

  const count = async () => {
    setCounting(true);
    setProblem(null);
    try {
      const images = await Promise.all(photos.map((p) => toUploadJpeg(p, 1024)));
      const res = await estimateFood(describe, images);
      if (res.ok) applyItems(res.estimate.items, res.estimate.title);
      else
        setProblem(
          res.error === 'not_food'
            ? 'We couldn’t find food or a drink there. Try describing it in a few words.'
            : res.error === 'offline'
              ? 'You’re offline. Enter the calories yourself, or try again when you’re back online.'
              : res.error === 'limit'
                ? res.message
                : 'Couldn’t count that one. Try again, or enter the calories yourself.',
        );
    } finally {
      setCounting(false);
    }
  };

  const addPhoto = () =>
    Alert.alert('Add a photo', undefined, [
      { text: 'Take photo', onPress: () => takePhoto().then((p) => p && setPhotos((ps) => [...ps, p])) },
      { text: 'Choose from library', onPress: () => pickPhoto().then((p) => p && setPhotos((ps) => [...ps, p])) },
      { text: 'Cancel', style: 'cancel' },
    ]);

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

        {/* Describe or photograph it, and we count it. */}
        <View style={styles.describeCard}>
          <TextInput
            value={describe}
            onChangeText={setDescribe}
            placeholder="2 eggs, toast with butter, oat latte"
            placeholderTextColor={color.muted}
            accessibilityLabel="Describe what you ate"
            multiline
            style={styles.describeInput}
          />
          {photos.length > 0 && (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {photos.map((p, k) => (
                <View key={p.uri}>
                  <Image
                    source={{ uri: p.uri }}
                    style={styles.thumb}
                    contentFit="cover"
                    accessibilityIgnoresInvertColors
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove photo ${k + 1}`}
                    onPress={() => setPhotos(photos.filter((x) => x.uri !== p.uri))}
                    hitSlop={8}
                    style={styles.thumbRemove}
                  >
                    <Close size={10} color={color.onInk} />
                  </Pressable>
                </View>
              ))}
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add a photo"
              disabled={photos.length >= MAX_PHOTOS}
              onPress={addPhoto}
              style={[styles.photoBtn, photos.length >= MAX_PHOTOS && { opacity: 0.4 }]}
            >
              <Camera size={18} />
              <Text style={styles.photoBtnText}>Photo</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={!canCount}
              onPress={count}
              style={[styles.countBtn, !canCount && { opacity: 0.4 }]}
            >
              {counting ? (
                <ActivityIndicator color={color.onInk} />
              ) : (
                <Text style={styles.countBtnText}>{items.length ? 'Count again' : 'Count calories'}</Text>
              )}
            </Pressable>
          </View>
        </View>
        {problem && <Text style={[type.small, { color: color.accent }]}>{problem}</Text>}

        {items.length > 0 && (
          <View style={styles.items} accessibilityLabel="What we counted">
            {items.map((it, k) => (
              <View key={`${it.name}-${k}`} style={[styles.itemRow, k > 0 && styles.itemBorder]}>
                <View style={{ flex: 1 }}>
                  <Text style={type.bodyMedium}>{it.name}</Text>
                  <Text style={type.small}>
                    {[it.portion, `P ${it.protein} · C ${it.carbs} · F ${it.fat}`].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <Text style={styles.itemKcal}>{fmt(it.kcal)}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${it.name}`}
                  onPress={() => applyItems(items.filter((_, j) => j !== k))}
                  hitSlop={8}
                  style={styles.itemRemove}
                >
                  <Close size={11} color={color.muted} />
                </Pressable>
              </View>
            ))}
          </View>
        )}

        <View style={{ gap: 6 }}>
          <Eyebrow>Name</Eyebrow>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Coffee, snack, dinner out…"
            placeholderTextColor={color.muted}
            accessibilityLabel="Name"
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
                    setItems([]);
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

        {settings &&
          (settings.trackWater ? (
            <WaterCard
              glasses={settings.water[day] ?? 0}
              goal={settings.waterGoal}
              onChange={(n) => setWater(db, day, n)}
              onGoal={(g) => saveSettings(db, { waterGoal: g })}
            />
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={() => saveSettings(db, { trackWater: true })}
              style={styles.waterOffer}
            >
              <Drop size={18} />
              <Text style={[type.bodyMedium, { flex: 1 }]}>Track water too</Text>
              <Text style={type.small}>Optional</Text>
            </Pressable>
          ))}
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

/** Glasses of water for the day: tap a glass to fill up to it, − and + for one more or less. */
function WaterCard({
  glasses,
  goal,
  onChange,
  onGoal,
}: {
  glasses: number;
  goal: number;
  onChange: (n: number) => void;
  onGoal: (g: number) => void;
}) {
  const shown = Math.max(goal, glasses);
  return (
    <View style={styles.water}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Eyebrow>Water</Eyebrow>
          <Text style={type.bodyMedium}>
            {glasses} of {goal} glasses · {((glasses * WATER_GLASS_ML) / 1000).toFixed(glasses % 4 ? 2 : 1)} l
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="One glass less"
          disabled={glasses === 0}
          onPress={() => onChange(glasses - 1)}
          style={[styles.kcalBtn, glasses === 0 && { opacity: 0.4 }]}
        >
          <Text style={styles.kcalBtnText}>−</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="One more glass"
          onPress={() => onChange(glasses + 1)}
          style={[styles.kcalBtn, { backgroundColor: color.ink }]}
        >
          <Text style={[styles.kcalBtnText, { color: color.onInk }]}>+</Text>
        </Pressable>
      </View>
      <View style={styles.glasses} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {Array.from({ length: shown }, (_, k) => (
          <Pressable key={k} onPress={() => onChange(k + 1 === glasses ? k : k + 1)} hitSlop={2} style={styles.glass}>
            <Drop size={22} color={k < glasses ? color.ink : color.borderStrong} />
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={type.small}>
          Goal · {goal} glasses of {WATER_GLASS_ML} ml
        </Text>
        <View style={{ flexDirection: 'row', gap: 14 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Lower water goal"
            disabled={goal <= 4}
            onPress={() => onGoal(goal - 1)}
            hitSlop={8}
          >
            <Text style={[type.link, goal <= 4 && { opacity: 0.4 }]}>−1</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Raise water goal"
            disabled={goal >= 16}
            onPress={() => onGoal(goal + 1)}
            hitSlop={8}
          >
            <Text style={[type.link, goal >= 16 && { opacity: 0.4 }]}>+1</Text>
          </Pressable>
        </View>
      </View>
    </View>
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
  describeCard: { padding: 12, borderRadius: 20, backgroundColor: color.surface, gap: 10 },
  describeInput: {
    minHeight: 64,
    paddingHorizontal: 4,
    paddingTop: 4,
    fontFamily: font.body,
    fontSize: 16,
    lineHeight: 22,
    color: color.ink,
    textAlignVertical: 'top',
  },
  thumb: { width: 64, height: 64, borderRadius: 12 },
  thumbRemove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoBtn: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.bg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  photoBtnText: { fontFamily: font.medium, fontSize: 14, color: color.ink },
  countBtn: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    backgroundColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBtnText: { fontFamily: font.medium, fontSize: 14, color: color.onInk },
  items: { borderRadius: 20, borderWidth: 1, borderColor: color.border, paddingHorizontal: 14 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  itemBorder: { borderTopWidth: 1, borderTopColor: color.borderSoft },
  itemKcal: { fontFamily: font.semibold, fontSize: 15, color: color.ink, fontVariant: ['tabular-nums'] },
  itemRemove: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  water: { padding: 16, borderRadius: 20, borderWidth: 1, borderColor: color.border, gap: 12 },
  glasses: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  glass: { width: 32, height: 36, alignItems: 'center', justifyContent: 'center' },
  waterOffer: {
    height: 52,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: color.border,
    borderStyle: 'dashed',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
