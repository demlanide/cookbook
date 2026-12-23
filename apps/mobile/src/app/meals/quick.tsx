import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  MEAL_SLOTS,
  SLOT_LABEL,
  dayKey,
  foodTotals,
  parseDay,
  shortDate,
  slotForTime,
  type FoodItem,
  type MealSlot,
} from '@dinnershelf/shared';

import { useAiConsent } from '@/components/ai-consent';
import { Barcode, Camera, Close, Plus } from '@/components/icons';
import { CalorieNote } from '@/components/calorie-note';
import { LimitSheet } from '@/components/limit-sheet';
import { ModalBar, ModalFooter, ModalScroll } from '@/components/modal';
import { Display, Eyebrow, Italic, PrimaryButton, Segmented, Sheet } from '@/components/ui';
import { getMeal, listMeals, quickAdd, recentQuickAdds, removeMeal, updateQuickAdd } from '@/db/meals';
import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { estimateFood } from '@/lib/api';
import { pickPhoto, takePhoto, toUploadJpeg, type PickedImage } from '@/lib/photos';
import { openScan } from '@/lib/scan';
import { color, font, type } from '@/theme';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const MAX_PHOTOS = 3;

type Item = FoodItem & { key: string };
let nextKey = 0;
const withKey = (i: FoodItem): Item => ({ ...i, key: String(nextKey++) });

/**
 * Log what isn't a saved recipe, the way calorie trackers do: a meal is a list of foods.
 * Describe or photograph what you ate and we count it; recent foods and your own numbers
 * go on the same list. Every item can be opened and corrected. With `id`, an earlier quick
 * add opens again to see what it was made of and change it.
 */
export default function QuickAddScreen() {
  const params = useLocalSearchParams<{ day?: string; slot?: MealSlot; id?: string; photo?: string; scan?: string }>();
  const editId = params.id ?? null;
  const db = useSQLiteContext();
  const [foot, setFoot] = useState(110);
  const [newDay] = useState(() => params.day ?? dayKey(new Date()));
  const [slot, setSlot] = useState<MealSlot>(() => params.slot ?? slotForTime(new Date()));
  const [describe, setDescribe] = useState('');
  const [photos, setPhotos] = useState<PickedImage[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [title, setTitle] = useState('');
  const titleEdited = useRef(false);
  const [counting, setCounting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState<Item | 'new' | null>(null);
  const [limit, setLimit] = useState<{ limit: number; resetsAt: string } | null>(null);
  const [saving, setSaving] = useState(false);
  // The footer steps aside while typing: in a sheet the keyboard would cover half of it.
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', () => setKeyboard(true));
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboard(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  // An earlier meal: its foods, or one line with its totals when it was saved before foods were kept.
  const [loadedDay, setLoadedDay] = useState<string | null>(null);
  useEffect(() => {
    if (!editId) return;
    getMeal(db, editId).then((m) => {
      if (!m) return router.back();
      setLoadedDay(m.day);
      setSlot(m.slot);
      titleEdited.current = true;
      setTitle(m.title);
      setItems(
        (m.items?.length
          ? m.items
          : [
              {
                name: m.title,
                portion: '',
                kcal: Math.round(m.kcal ?? 0),
                protein: Math.round(m.protein ?? 0),
                carbs: Math.round(m.carbs ?? 0),
                fat: Math.round(m.fat ?? 0),
              },
            ]
        ).map(withKey),
      );
    });
  }, [db, editId]);
  const ai = useAiConsent();
  const day = loadedDay ?? newDay;
  const recent = useDbQuery(recentQuickAdds, []) ?? [];
  const meals = useDbQuery((d) => listMeals(d, day, day), [day]);
  const settings = useDbQuery(getSettings, []);

  const isToday = day === dayKey(new Date());
  // Opened again, this meal is already in the day's total: count the others, then this one as it is now.
  const eaten = (meals ?? []).filter((m) => m.logged && m.id !== editId).reduce((s, m) => s + (m.kcal ?? 0), 0);
  const total = foodTotals(items);
  const name = title.trim() || autoTitle(items);
  const canCount = (describe.trim().length > 0 || photos.length > 0) && !counting;
  const canAdd = items.length > 0 && !saving;

  /**
   * Adds foods to the meal. The first count names it (AI's name, or the food's); later counts keep
   * that name, unless it was only the list of foods, which then grows. Typing a name stops all this.
   * Built on the latest list, so a count that comes back late doesn't drop changes made meanwhile.
   */
  const addItems = (added: FoodItem[], suggested?: string) => {
    setItems((prev) => {
      const next = [...prev, ...added.map(withKey)];
      if (!titleEdited.current) {
        setTitle((t) =>
          prev.length === 0 ? (suggested ?? autoTitle(next)) : t === autoTitle(prev) ? autoTitle(next) : t,
        );
      }
      return next;
    });
  };

  /** Counts what's described and photographed, or, from "Snap a meal", the photo just taken. */
  const count = async (snapped?: PickedImage[]) => {
    // Nothing goes to the AI before the person allows it; "Not now" keeps what they typed.
    if (!(await ai.ensure())) return;
    setCounting(true);
    setProblem(null);
    try {
      const images = await Promise.all((snapped ?? photos).map((p) => toUploadJpeg(p, 1024)));
      const res = await estimateFood(describe, images);
      if (res.ok) {
        addItems(res.estimate.items, res.estimate.title);
        setDescribe('');
        setPhotos([]);
      } else if (res.error === 'limit') {
        setLimit({ limit: res.limit ?? 10, resetsAt: res.resetsAt ?? new Date().toISOString() });
      } else {
        setProblem(
          res.error === 'not_food'
            ? 'We couldn’t find food or a drink there. Try a few words, like “2 eggs and toast”.'
            : res.error === 'offline'
              ? 'You’re offline. Add it yourself below, or try again when you’re back online.'
              : 'Couldn’t count that one. Try again, or add it yourself below.',
        );
      }
    } finally {
      setCounting(false);
    }
  };

  // "Snap a meal" from the + button: straight to the camera, then counted. Cancelling leaves the screen open.
  const snapped = useRef(false);
  useEffect(() => {
    if (params.photo !== '1' || editId || snapped.current) return;
    snapped.current = true;
    takePhoto().then((p) => {
      if (!p) return;
      setPhotos([p]);
      void count([p]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scan = () =>
    openScan({
      onFood: (food) => addItems([food], food.name),
      onPhoto: () => takePhoto().then((p) => p && setPhotos((ps) => [...ps, p].slice(0, MAX_PHOTOS))),
      onOwn: () => setEditing('new'),
    });
  // "Scan a barcode" from the tabs: straight to the scanner.
  const scanned = useRef(false);
  useEffect(() => {
    if (params.scan !== '1' || editId || scanned.current) return;
    scanned.current = true;
    scan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addPhoto = () =>
    Alert.alert('Add a photo of your food', undefined, [
      { text: 'Take photo', onPress: () => takePhoto().then((p) => p && setPhotos((ps) => [...ps, p])) },
      { text: 'Choose from library', onPress: () => pickPhoto().then((p) => p && setPhotos((ps) => [...ps, p])) },
      { text: 'Cancel', style: 'cancel' },
    ]);

  const save = async () => {
    setSaving(true);
    try {
      const foods = items.map(({ key: _key, ...it }) => it);
      const meal = {
        slot,
        title: name,
        kcal: total.kcal,
        protein: total.protein,
        carbs: total.carbs,
        fat: total.fat,
        items: foods,
      };
      if (editId) await updateQuickAdd(db, editId, meal);
      else await quickAdd(db, { ...meal, day });
      router.back();
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      <ModalBar title={`${isToday ? 'Today · ' : ''}${shortDate(parseDay(day))}`} />
      <ModalScroll under={keyboard ? 0 : foot}>
        <Display size={36}>
          {editId ? (
            <>
              Your <Italic>meal</Italic>
            </>
          ) : (
            <>
              Quick <Italic>add</Italic>
            </>
          )}
        </Display>

        <Segmented label="Meal" options={MEAL_SLOTS.map((s) => [s, SLOT_LABEL[s]])} value={slot} onChange={setSlot} />

        {/* Describe or photograph it; counted foods join the list below. */}
        <View style={styles.describeCard}>
          <TextInput
            value={describe}
            onChangeText={setDescribe}
            placeholder={
              items.length ? 'Anything else? A drink, a side…' : 'What did you eat? “2 eggs, toast, oat latte”'
            }
            placeholderTextColor={color.muted}
            accessibilityLabel="Describe what you ate"
            multiline
            submitBehavior="blurAndSubmit"
            returnKeyType="done"
            onSubmitEditing={() => canCount && count()}
            style={styles.describeInput}
          />
          {photos.length > 0 && (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {photos.map((p, k) => (
                <View key={p.uri}>
                  <Image source={{ uri: p.uri }} style={styles.thumb} contentFit="cover" />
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
              accessibilityLabel="Add a photo of your food"
              disabled={photos.length >= MAX_PHOTOS || counting}
              onPress={addPhoto}
              style={[styles.photoBtn, photos.length >= MAX_PHOTOS && { opacity: 0.4 }]}
            >
              <Camera size={18} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Scan a barcode"
              disabled={counting}
              onPress={scan}
              style={styles.photoBtn}
            >
              <Barcode size={20} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={!canCount}
              onPress={() => count()}
              style={[styles.countBtn, !canCount && { opacity: 0.35 }]}
            >
              {counting ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <ActivityIndicator color={color.onInk} />
                  <Text style={styles.countBtnText}>Counting…</Text>
                </View>
              ) : (
                <Text style={styles.countBtnText}>Count calories</Text>
              )}
            </Pressable>
          </View>
        </View>
        {problem && <Text style={[type.small, { color: color.accent, marginTop: -6 }]}>{problem}</Text>}

        {items.length > 0 ? (
          <View style={styles.meal}>
            <TextInput
              value={title}
              placeholder={autoTitle(items) || 'Name this meal'}
              placeholderTextColor={color.muted}
              onChangeText={(t) => {
                titleEdited.current = true;
                setTitle(t);
              }}
              accessibilityLabel="Meal name"
              style={styles.mealName}
              returnKeyType="done"
            />
            {items.map((it) => (
              <Pressable
                key={it.key}
                accessibilityRole="button"
                accessibilityHint="Opens it to change the numbers"
                onPress={() => setEditing(it)}
                style={styles.itemRow}
              >
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={type.bodyMedium} numberOfLines={1}>
                    {it.name}
                  </Text>
                  <Text style={type.small} numberOfLines={1}>
                    {[it.portion, `P ${it.protein} · C ${it.carbs} · F ${it.fat}`].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <Text style={styles.itemKcal}>{fmt(it.kcal)}</Text>
              </Pressable>
            ))}
            <Pressable accessibilityRole="button" onPress={() => setEditing('new')} style={styles.addOwn}>
              <Plus size={13} />
              <Text style={styles.addOwnText}>Add an item yourself</Text>
            </Pressable>
            <View style={styles.totalRow}>
              <View>
                <Text style={styles.totalKcal}>
                  {fmt(total.kcal)} <Text style={styles.totalUnit}>kcal</Text>
                </Text>
                <Text style={type.small}>
                  Protein {total.protein} g · Carbs {total.carbs} g · Fat {total.fat} g
                </Text>
              </View>
            </View>
            <CalorieNote where="quick" />
          </View>
        ) : editId ? (
          <ActivityIndicator style={{ marginTop: 20 }} />
        ) : (
          <View style={{ gap: 10 }}>
            {recent.length > 0 && (
              <>
                <Eyebrow>Recent</Eyebrow>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {recent.map((r) => (
                    <Pressable
                      key={r.title}
                      accessibilityRole="button"
                      accessibilityLabel={`${r.title}, ${Math.round(r.kcal)} kcal`}
                      onPress={() =>
                        addItems(
                          [
                            {
                              name: r.title,
                              portion: '',
                              kcal: Math.round(r.kcal),
                              protein: Math.round(r.protein ?? 0),
                              carbs: Math.round(r.carbs ?? 0),
                              fat: Math.round(r.fat ?? 0),
                            },
                          ],
                          r.title,
                        )
                      }
                      style={styles.recent}
                    >
                      <Text style={styles.recentText}>
                        {r.title} <Text style={{ color: color.muted }}>· {Math.round(r.kcal)}</Text>
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </>
            )}
            <Pressable accessibilityRole="button" onPress={() => setEditing('new')} hitSlop={6}>
              <Text style={[type.link, { fontSize: 14 }]}>Know the calories? Enter them yourself</Text>
            </Pressable>
          </View>
        )}
      </ModalScroll>

      {!keyboard && (
        <ModalFooter onHeight={setFoot}>
          {settings?.tracking && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={[type.small, { fontSize: 13 }]}>{isToday ? 'Today' : 'That day'} after adding</Text>
              <Text style={[type.small, { fontSize: 13 }]}>
                <Text style={{ color: color.ink, fontFamily: font.semibold }}>{fmt(eaten + total.kcal)}</Text> /{' '}
                {fmt(settings.kcalGoal)} kcal
              </Text>
            </View>
          )}
          <PrimaryButton
            label={
              saving
                ? editId
                  ? 'Saving…'
                  : 'Adding…'
                : editId
                  ? `Save · ${fmt(total.kcal)} kcal`
                  : items.length
                    ? `Add to ${SLOT_LABEL[slot]} · ${fmt(total.kcal)} kcal`
                    : `Add to ${SLOT_LABEL[slot]}`
            }
            onPress={save}
            disabled={!canAdd}
            style={!canAdd && { opacity: 0.35 }}
          />
          {editId && (
            <Pressable
              accessibilityRole="button"
              hitSlop={6}
              style={{ alignSelf: 'center' }}
              onPress={() =>
                Alert.alert('Remove this meal?', 'It comes off the day and its calories with it.', [
                  { text: 'Keep it', style: 'cancel' },
                  {
                    text: 'Remove',
                    style: 'destructive',
                    onPress: () => removeMeal(db, editId).then(() => router.back()),
                  },
                ])
              }
            >
              <Text style={[type.link, { color: color.accent }]}>Remove from Meals</Text>
            </Pressable>
          )}
        </ModalFooter>
      )}

      <LimitSheet
        visible={!!limit}
        onClose={() => setLimit(null)}
        limit={limit?.limit ?? 10}
        resetsAt={limit?.resetsAt ?? new Date().toISOString()}
      />
      {ai.sheet}

      <ItemSheet
        item={editing}
        onClose={() => setEditing(null)}
        onSave={(it) => {
          if (editing === 'new') addItems([it], it.name);
          else if (editing) setItems(items.map((x) => (x.key === editing.key ? { ...it, key: x.key } : x)));
          setEditing(null);
        }}
        onRemove={() => {
          if (editing && editing !== 'new') setItems(items.filter((x) => x.key !== editing.key));
          setEditing(null);
        }}
      />
    </KeyboardAvoidingView>
  );
}

/** "Eggs, toast & latte": the meal's name until someone writes their own. */
function autoTitle(items: Item[]): string {
  const names = items.map((i) => i.name);
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names[0]}, ${names[1]} & ${names.length - 2} more`;
}

/** Change one food, or add one with your own numbers. */
function ItemSheet({
  item,
  onClose,
  onSave,
  onRemove,
}: {
  item: Item | 'new' | null;
  onClose: () => void;
  onSave: (it: FoodItem) => void;
  onRemove: () => void;
}) {
  const isNew = item === 'new';
  const start = item && item !== 'new' ? item : null;
  // Re-seeded each time the sheet opens on a different item.
  const [form, setForm] = useState({ name: '', kcal: '', protein: '', carbs: '', fat: '' });
  const [seeded, setSeeded] = useState<string | null>(null);
  const seedKey = item === null ? null : isNew ? 'new' : start!.key;
  if (seedKey !== seeded) {
    setSeeded(seedKey);
    // Closing keeps the values on screen while the sheet slides away.
    if (seedKey !== null)
      setForm(
        start
          ? {
              name: start.name,
              kcal: String(start.kcal),
              protein: String(start.protein),
              carbs: String(start.carbs),
              fat: String(start.fat),
            }
          : { name: '', kcal: '', protein: '', carbs: '', fat: '' },
      );
  }
  const num = (s: string) => (Number.isFinite(Number(s)) ? Math.max(0, Math.round(Number(s))) : 0);
  const ok = form.name.trim().length > 0 && num(form.kcal) > 0;

  return (
    <Sheet visible={item !== null} onClose={onClose} label={isNew ? 'Add an item' : 'Change item'}>
      <Display size={24}>
        {isNew ? (
          'Add an item'
        ) : (
          <>
            Change <Italic>item</Italic>
          </>
        )}
      </Display>
      <TextInput
        value={form.name}
        onChangeText={(name) => setForm({ ...form, name })}
        placeholder="Name, e.g. Banana"
        placeholderTextColor={color.muted}
        accessibilityLabel="Name"
        autoFocus={isNew}
        style={styles.sheetInput}
      />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(
          [
            ['kcal', 'kcal'],
            ['protein', 'Protein g'],
            ['carbs', 'Carbs g'],
            ['fat', 'Fat g'],
          ] as const
        ).map(([k, label]) => (
          <View key={k} style={{ flex: k === 'kcal' ? 1.3 : 1, gap: 4 }}>
            <Text style={type.small}>{label}</Text>
            <TextInput
              value={form[k]}
              onChangeText={(t) => setForm({ ...form, [k]: t.replace(/[^\d]/g, '').slice(0, 5) })}
              keyboardType="number-pad"
              accessibilityLabel={label}
              selectTextOnFocus
              style={[styles.sheetInput, k === 'kcal' && { fontFamily: font.semibold }]}
            />
          </View>
        ))}
      </View>
      <PrimaryButton
        label={isNew ? 'Add' : 'Save'}
        disabled={!ok}
        style={!ok && { opacity: 0.35 }}
        onPress={() =>
          onSave({
            name: form.name.trim(),
            portion: start?.portion ?? '',
            kcal: num(form.kcal),
            protein: num(form.protein),
            carbs: num(form.carbs),
            fat: num(form.fat),
          })
        }
      />
      {!isNew && (
        <Pressable accessibilityRole="button" onPress={onRemove} hitSlop={6} style={{ alignSelf: 'center' }}>
          <Text style={[type.link, { color: color.accent }]}>Remove from this meal</Text>
        </Pressable>
      )}
    </Sheet>
  );
}

/** One line for water: glasses so far, tap a drop to fill up to it. The goal is set in Profile. */
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  describeCard: { padding: 12, borderRadius: 22, backgroundColor: color.surface, gap: 10 },
  describeInput: {
    minHeight: 56,
    paddingHorizontal: 6,
    paddingTop: 6,
    fontFamily: font.body,
    fontSize: 16,
    lineHeight: 22,
    color: color.ink,
    textAlignVertical: 'top',
  },
  thumb: { width: 60, height: 60, borderRadius: 12 },
  thumbRemove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: color.mark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBtn: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    backgroundColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBtnText: { fontFamily: font.medium, fontSize: 15, color: color.onInk },
  meal: {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: color.border,
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 16,
  },
  mealName: {
    fontFamily: font.display,
    fontSize: 22,
    color: color.ink,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.borderSoft,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.borderSoft,
  },
  itemKcal: { fontFamily: font.semibold, fontSize: 15, color: color.ink, fontVariant: ['tabular-nums'] },
  addOwn: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 48 },
  addOwnText: { fontFamily: font.medium, fontSize: 14, color: color.ink },
  totalRow: { borderTopWidth: 1, borderTopColor: color.ink, paddingVertical: 12 },
  totalKcal: { fontFamily: font.display, fontSize: 30, lineHeight: 36, color: color.ink },
  totalUnit: { fontFamily: font.medium, fontSize: 14, color: color.muted },
  recent: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: color.border,
    justifyContent: 'center',
  },
  recentText: { fontFamily: font.medium, fontSize: 13, color: color.ink },
  sheetInput: {
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: color.border,
    fontFamily: font.body,
    fontSize: 16,
    color: color.ink,
  },
});
