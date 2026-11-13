import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatQuantity, type Ingredient, type Nutrition, type RecipeDraft, type Step } from '@dinnershelf/shared';

import { useAiConsent } from '@/components/ai-consent';
import { CollectionPicker } from '@/components/collection-picker';
import { Close, Plus } from '@/components/icons';
import { RecipeArt } from '@/components/recipe-art';
import { Eyebrow } from '@/components/ui';
import { listCollections } from '@/db/repo';
import { useDbQuery } from '@/db/use-db-query';
import { LimitSheet } from '@/components/limit-sheet';
import { estimateNutrition } from '@/lib/api';
import { useRemote } from '@/lib/discover';
import { fetchPlan } from '@/lib/plan';
import { buildDraft } from '@/lib/editor-draft';
import { pickPhoto } from '@/lib/photos';
import { color, font, space, type } from '@/theme';

type IngRow = { key: number; amount: string; name: string; estimated?: boolean };
type StepRow = { key: number; text: string; original: Step | null };

export type EditorResult = {
  draft: RecipeDraft;
  /** New local cover picked in the editor, or undefined when unchanged. */
  coverUri: string | undefined;
  collectionIds: string[];
  /** True when nutrition was asked for but the server could not be reached. */
  nutritionMissing: boolean;
};

let keySeq = 0;
const key = () => ++keySeq;

function toIngRow(i: Ingredient): IngRow {
  const amount = i.quantity === null ? i.unit : `${formatQuantity(i.quantity)}${i.unit ? ` ${i.unit}` : ''}`;
  return { key: key(), amount, name: i.name, estimated: i.estimated };
}

/**
 * One editor for three jobs: checking a recipe read from screenshots, typing one in,
 * and changing a saved one. The caller decides what Save does with the result.
 */
export function RecipeEditor({
  heading,
  initial,
  initialCover,
  tone,
  initialCollectionIds,
  saveLabel,
  /** New recipes without nutrition start with the estimate switched on. */
  nutritionDefault,
  onCancel,
  onSave,
  banner,
}: {
  heading: string;
  initial: RecipeDraft;
  initialCover: string | null;
  tone: string;
  initialCollectionIds: string[];
  saveLabel: string;
  nutritionDefault: boolean;
  onCancel: () => void;
  onSave: (result: EditorResult) => Promise<void>;
  banner?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const collections = useDbQuery(listCollections, []) ?? [];

  const [title, setTitle] = useState(initial.title);
  const [minutes, setMinutes] = useState(initial.totalMinutes ? String(initial.totalMinutes) : '');
  const [servings, setServings] = useState(initial.servings);
  const [ings, setIngs] = useState<IngRow[]>(() =>
    initial.ingredients.length ? initial.ingredients.map(toIngRow) : [{ key: key(), amount: '', name: '' }],
  );
  const [steps, setSteps] = useState<StepRow[]>(() =>
    initial.steps.length
      ? initial.steps.map((s) => ({ key: key(), text: s.text, original: s }))
      : [{ key: key(), text: '', original: null }],
  );
  const [sourceUrl, setSourceUrl] = useState(initial.source.url ?? '');
  const [cover, setCover] = useState<string | null>(initialCover);
  const [coverChanged, setCoverChanged] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(initialCollectionIds));
  // Counting nutrition is an AI use; typing it in is free. On by default only with Premium.
  const plan = useRemote(fetchPlan, []).data ?? null;
  const unlimited = plan?.premium === true;
  const [recalcChoice, setRecalc] = useState<boolean | null>(null);
  const recalc = recalcChoice ?? (nutritionDefault && unlimited);
  const [manual, setManual] = useState(() => toManual(initial.nutrition));
  const [manualTouched, setManualTouched] = useState(false);
  const [limit, setLimit] = useState<{ limit: number; resetsAt: string } | null>(null);
  // Counting with AI asks first; nothing is sent before the person allows it.
  const ai = useAiConsent();
  const [touchedAmounts, setTouchedAmounts] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Changing what goes in changes the numbers: with Premium, count them again.
  const markAmountsChanged = () => {
    if (!touchedAmounts) {
      setTouchedAmounts(true);
      if (unlimited) setRecalc(true);
    }
  };

  const updateIng = (k: number, patch: Partial<IngRow>) => {
    // A typed amount is the cook's own, no longer our estimate.
    setIngs((rows) =>
      rows.map((r) => (r.key === k ? { ...r, ...patch, ...('amount' in patch ? { estimated: false } : {}) } : r)),
    );
    markAmountsChanged();
  };
  const updateStep = (k: number, text: string) =>
    setSteps((rows) => rows.map((r) => (r.key === k ? { ...r, text } : r)));

  const changeCover = async () => {
    const photo = await pickPhoto();
    if (photo) {
      setCover(photo.uri);
      setCoverChanged(true);
    }
  };

  const save = async () => {
    const built = buildDraft({ title, minutes, servings, ingredients: ings, steps, sourceUrl }, initial);
    if (!built.ok) return setError(built.error);
    const { draft } = built;
    setError(null);
    setSaving(true);
    try {
      let nutrition: Nutrition | null = manualTouched ? fromManual(manual, initial.nutrition) : initial.nutrition;
      let nutritionMissing = false;
      if (recalc && draft.ingredients.length && !(await ai.ensure())) {
        // "Not now": the AI switch goes off and they stay here, free to type the numbers in.
        setRecalc(false);
        return;
      }
      if (recalc && draft.ingredients.length) {
        const estimate = await estimateNutrition({ title: draft.title, servings, ingredients: draft.ingredients });
        if (estimate.ok) nutrition = estimate.nutrition;
        else if (estimate.error === 'limit') {
          // Out of free AI uses: stay here, so they can type the numbers in or go Premium.
          setRecalc(false);
          setLimit({ limit: estimate.limit ?? 10, resetsAt: estimate.resetsAt ?? new Date().toISOString() });
          return;
        } else nutritionMissing = true;
      }
      await onSave({
        draft: { ...draft, nutrition },
        coverUri: coverChanged ? (cover ?? undefined) : undefined,
        collectionIds: [...picked],
        nutritionMissing,
      });
    } finally {
      setSaving(false);
    }
  };

  const n = initial.nutrition;

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {/* A modal: below the status bar already on iOS, and the layout makes room on Android. */}
      <View style={[styles.header, { paddingTop: 8 }]}>
        <Pressable accessibilityRole="button" onPress={onCancel} hitSlop={10}>
          <Text style={styles.headerLink}>Cancel</Text>
        </Pressable>
        <Eyebrow>{heading}</Eyebrow>
        <Pressable accessibilityRole="button" onPress={save} disabled={saving} hitSlop={10}>
          {saving ? <ActivityIndicator color={color.ink} /> : <Text style={styles.headerSave}>{saveLabel}</Text>}
        </Pressable>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}
      >
        {banner}
        {error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}

        <View style={styles.coverRow}>
          <RecipeArt imageUri={cover} tone={tone} style={styles.cover} />
          <Pressable accessibilityRole="button" onPress={changeCover} style={styles.pill}>
            <Text style={styles.pillText}>{cover ? 'Change photo' : 'Add a photo'}</Text>
          </Pressable>
        </View>

        <Field label="Title">
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="e.g. Grandma’s lemon cake"
            placeholderTextColor={color.muted}
            multiline
            style={[styles.input, styles.titleInput]}
            accessibilityLabel="Title"
          />
        </Field>

        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Field label="Total time, min" style={{ flex: 1 }}>
            <TextInput
              value={minutes}
              onChangeText={(t) => setMinutes(t.replace(/[^\d]/g, ''))}
              keyboardType="number-pad"
              placeholder="30"
              placeholderTextColor={color.muted}
              style={styles.input}
              accessibilityLabel="Total time in minutes"
            />
          </Field>
          <Field label="Servings" style={{ flex: 1 }}>
            <View style={styles.stepper}>
              <StepBtn
                label="−"
                a11y="Fewer servings"
                onPress={() => (setServings((s) => Math.max(1, s - 1)), markAmountsChanged())}
              />
              <Text style={styles.stepperValue}>{servings}</Text>
              <StepBtn
                label="+"
                a11y="More servings"
                onPress={() => (setServings((s) => Math.min(50, s + 1)), markAmountsChanged())}
              />
            </View>
          </Field>
        </View>

        <Section title="Ingredients" hint="Amount first: 1½ cup, 200 g, to taste">
          {ings.map((r, i) => (
            <View key={r.key} style={styles.ingRow}>
              <TextInput
                value={r.amount}
                onChangeText={(t) => updateIng(r.key, { amount: t })}
                placeholder="1 cup"
                placeholderTextColor={color.muted}
                style={[styles.input, styles.amount]}
                accessibilityLabel={`Ingredient ${i + 1} amount`}
              />
              <TextInput
                value={r.name}
                onChangeText={(t) => updateIng(r.key, { name: t })}
                placeholder="Ingredient"
                placeholderTextColor={color.muted}
                style={[styles.input, { flex: 1 }]}
                accessibilityLabel={`Ingredient ${i + 1}`}
              />
              <RemoveBtn
                a11y={`Remove ingredient ${i + 1}`}
                onPress={() => {
                  setIngs((rows) => rows.filter((x) => x.key !== r.key));
                  markAmountsChanged();
                }}
              />
            </View>
          ))}
          <AddBtn
            label="Add ingredient"
            onPress={() => setIngs((rows) => [...rows, { key: key(), amount: '', name: '' }])}
          />
        </Section>

        <Section title="Method" hint="Times like “bake 20 min” become timers in cook mode">
          {steps.map((r, i) => (
            <View key={r.key} style={styles.stepRow}>
              <Text style={styles.stepNum}>{i + 1}</Text>
              <TextInput
                value={r.text}
                onChangeText={(t) => updateStep(r.key, t)}
                placeholder="What to do"
                placeholderTextColor={color.muted}
                multiline
                style={[styles.input, styles.stepInput]}
                accessibilityLabel={`Step ${i + 1}`}
              />
              <RemoveBtn
                a11y={`Remove step ${i + 1}`}
                onPress={() => setSteps((rows) => rows.filter((x) => x.key !== r.key))}
              />
            </View>
          ))}
          <AddBtn
            label="Add step"
            onPress={() => setSteps((rows) => [...rows, { key: key(), text: '', original: null }])}
          />
        </Section>

        <CollectionPicker
          collections={collections}
          picked={picked}
          onToggle={(id) =>
            setPicked((prev) => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            })
          }
          label="Collections"
        />

        <View style={{ gap: 12 }}>
          <View style={styles.switchRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={type.bodyMedium}>{n ? 'Recount nutrition with AI' : 'Count nutrition with AI'}</Text>
              <Text style={type.small}>
                {unlimited || !plan?.importLimit
                  ? 'Estimated from your ingredients'
                  : `Uses 1 of your free AI uses · ${Math.max(0, plan.importLimit - plan.importsUsed)} left this month`}
              </Text>
            </View>
            <Switch
              value={recalc}
              onValueChange={setRecalc}
              trackColor={{ true: color.ink, false: '#D8D7D2' }}
              accessibilityLabel="Count nutrition with AI"
            />
          </View>
          {!recalc && (
            <View style={{ gap: 6 }}>
              <Eyebrow>Per serving, if you know it</Eyebrow>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {MANUAL_FIELDS.map(([k, label]) => (
                  <View key={k} style={{ flex: 1, gap: 4 }}>
                    <TextInput
                      value={manual[k]}
                      onChangeText={(v) => {
                        setManual((m) => ({ ...m, [k]: v.replace(/[^0-9.]/g, '') }));
                        setManualTouched(true);
                      }}
                      keyboardType="decimal-pad"
                      placeholder="–"
                      placeholderTextColor={color.muted}
                      accessibilityLabel={label}
                      style={[styles.input, { textAlign: 'center', paddingHorizontal: 6 }]}
                    />
                    <Text style={[type.small, { textAlign: 'center', fontSize: 11 }]}>{label}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}
        </View>

        <Field label="Original link (optional)">
          <TextInput
            value={sourceUrl}
            onChangeText={setSourceUrl}
            placeholder="https://"
            placeholderTextColor={color.muted}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            style={styles.input}
            accessibilityLabel="Original link"
          />
        </Field>
      </ScrollView>
      <LimitSheet
        visible={!!limit}
        onClose={() => setLimit(null)}
        limit={limit?.limit ?? 10}
        resetsAt={limit?.resetsAt ?? new Date().toISOString()}
      />
      {ai.sheet}
    </KeyboardAvoidingView>
  );
}

type Manual = Record<'kcal' | 'protein' | 'carbs' | 'fat', string>;
const MANUAL_FIELDS: [keyof Manual, string][] = [
  ['kcal', 'kcal'],
  ['protein', 'Protein, g'],
  ['carbs', 'Carbs, g'],
  ['fat', 'Fat, g'],
];

function toManual(n: Nutrition | null): Manual {
  const f = (x: number | undefined) => (x === undefined ? '' : String(Math.round(x)));
  return { kcal: f(n?.kcal), protein: f(n?.protein), carbs: f(n?.carbs), fat: f(n?.fat) };
}

/** Typed-in numbers; none at all means no nutrition. */
function fromManual(m: Manual, before: Nutrition | null): Nutrition | null {
  const num = (s: string) => {
    const v = Number.parseFloat(s);
    return Number.isFinite(v) && v >= 0 ? Math.round(v) : 0;
  };
  if (!m.kcal.trim() && !m.protein.trim() && !m.carbs.trim() && !m.fat.trim()) return null;
  return {
    kcal: num(m.kcal),
    protein: num(m.protein),
    carbs: num(m.carbs),
    fat: num(m.fat),
    fiber: before?.fiber ?? null,
    sodium: before?.sodium ?? null,
  };
}

function Field({ label, children, style }: { label: string; children: React.ReactNode; style?: object }) {
  return (
    <View style={[{ gap: 6 }, style]}>
      <Eyebrow>{label}</Eyebrow>
      {children}
    </View>
  );
}

function Section({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <View style={{ gap: 2 }}>
        <Eyebrow>{title}</Eyebrow>
        <Text style={type.small}>{hint}</Text>
      </View>
      {children}
    </View>
  );
}

function StepBtn({ label, a11y, onPress }: { label: string; a11y: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} style={styles.stepBtn}>
      <Text style={{ fontFamily: font.body, fontSize: 20, color: color.ink }}>{label}</Text>
    </Pressable>
  );
}

function RemoveBtn({ a11y, onPress }: { a11y: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} hitSlop={6} style={styles.remove}>
      <Close size={12} color={color.muted} />
    </Pressable>
  );
}

function AddBtn({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.add}>
      <Plus size={14} />
      <Text style={styles.addText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  header: {
    paddingHorizontal: space.gutter,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  headerLink: { fontFamily: font.medium, fontSize: 15, color: color.ink, textDecorationLine: 'underline' },
  headerSave: { fontFamily: font.semibold, fontSize: 15, color: color.ink },
  body: { paddingHorizontal: space.gutter, paddingTop: 18, gap: 20 },
  error: { fontFamily: font.medium, fontSize: 14, color: color.accent },
  coverRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 14 },
  cover: {
    width: 120,
    height: 150,
    borderTopLeftRadius: 60,
    borderTopRightRadius: 60,
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
  },
  pill: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: color.border,
    justifyContent: 'center',
  },
  pillText: { fontFamily: font.medium, fontSize: 14, color: color.ink },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: color.border,
    fontFamily: font.body,
    fontSize: 15,
    color: color.ink,
  },
  titleInput: { fontFamily: font.display, fontSize: 22, lineHeight: 28 },
  stepper: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: color.border,
  },
  stepBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: color.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValue: { fontFamily: font.semibold, fontSize: 16, color: color.ink },
  ingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  amount: { width: 96 },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  stepNum: { width: 20, paddingTop: 12, fontFamily: font.displayItalic, fontSize: 20, color: color.accent },
  stepInput: { flex: 1, textAlignVertical: 'top' },
  remove: { width: 32, height: 48, alignItems: 'center', justifyContent: 'center' },
  add: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, alignSelf: 'flex-start' },
  addText: { fontFamily: font.medium, fontSize: 14, color: color.ink, textDecorationLine: 'underline' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
