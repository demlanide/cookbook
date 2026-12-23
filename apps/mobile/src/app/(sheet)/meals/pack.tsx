import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { productFromLabel, type Product, type ProductLabel } from '@dinnershelf/shared';

import { useAiConsent } from '@/components/ai-consent';
import { Camera, Check } from '@/components/icons';
import { LimitSheet } from '@/components/limit-sheet';
import { closeModal, ModalBar, ModalFooter, ModalScroll } from '@/components/modal';
import { Display, Italic, PrimaryButton, Segmented } from '@/components/ui';
import { readLabel, saveProduct } from '@/lib/api';
import { takePhoto, toUploadJpeg, type PickedImage } from '@/lib/photos';
import { currentPack } from '@/lib/quick-start';
import { color, font, type } from '@/theme';

type Form = Record<'name' | 'brand' | 'per' | 'kcal' | 'protein' | 'carbs' | 'fat', string> & {
  unit: 'g' | 'ml';
  serving: number | null;
  pack: number | null;
};

const num = (s: string) => (s.trim() ? Number(s.replace(',', '.')) : NaN);
const text = (n: number) => String(Math.round(n * 10) / 10);
const empty = (name = ''): Form => ({
  name,
  brand: '',
  per: '100',
  kcal: '',
  protein: '',
  carbs: '',
  fat: '',
  unit: 'g',
  serving: null,
  pack: null,
});
const fromLabel = (l: ProductLabel): Form => ({
  ...l,
  brand: l.brand ?? '',
  per: text(l.per),
  kcal: text(l.kcal),
  protein: text(l.protein),
  carbs: text(l.carbs),
  fat: text(l.fat),
});
const fromProduct = (p: Product): Form => fromLabel({ ...p, ...p.per100, per: 100 });

/**
 * A pack nobody has yet. Photograph the front and the nutrition facts and the numbers are filled in,
 * or type them; either way they are checked here before they are kept for the next scan.
 */
export default function PackScreen() {
  const [start] = useState(currentPack);
  const [front, setFront] = useState<PickedImage | null>(null);
  const [facts, setFacts] = useState<PickedImage | null>(null);
  const [form, setForm] = useState<Form | null>(() => (start?.product ? fromProduct(start.product) : null));
  /** As it was read, so that saving it untouched sends exactly the same numbers back. */
  const [read, setRead] = useState<{ label: ProductLabel; form: Form } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [limit, setLimit] = useState<{ limit: number; resetsAt: string } | null>(null);
  const [foot, setFoot] = useState(110);
  const ai = useAiConsent();

  const code = start?.code ?? '';
  const edit = (patch: Partial<Form>) => setForm((f) => f && { ...f, ...patch });
  const label: ProductLabel | null = !form
    ? null
    : read && read.form === form
      ? read.label
      : {
          name: form.name.trim(),
          brand: form.brand.trim() || null,
          unit: form.unit,
          per: num(form.per),
          kcal: num(form.kcal),
          // Left empty, a macro is none; calories have to be there.
          protein: num(form.protein || '0'),
          carbs: num(form.carbs || '0'),
          fat: num(form.fat || '0'),
          serving: form.serving,
          pack: form.pack,
        };
  const filled = !!label && !!label.name && label.per > 0 && Number.isFinite(label.kcal);
  const possible = filled && !!productFromLabel(code, label);

  const readPhotos = async () => {
    if (!facts || !(await ai.ensure())) return;
    setBusy(true);
    setProblem(null);
    try {
      const images = await Promise.all([front, facts].flatMap((p) => (p ? [toUploadJpeg(p)] : [])));
      const res = await readLabel(code, images);
      if (res.ok) {
        const next = fromLabel(res.label);
        setRead({ label: res.label, form: next });
        setForm(next);
      } else if (res.error === 'limit') {
        const l = res as { limit?: number; resetsAt?: string };
        setLimit({ limit: l.limit ?? 10, resetsAt: l.resetsAt ?? new Date().toISOString() });
      } else {
        setProblem(
          res.error === 'unreadable'
            ? 'We couldn’t read the numbers. Take the nutrition facts again, closer and in good light.'
            : res.error === 'offline'
              ? 'You’re offline. Try again when you’re back.'
              : res.error === 'busy'
                ? 'That’s a lot for one day. Type the numbers in, or try again tomorrow.'
                : 'Couldn’t read it. Try again, or type the numbers in.',
        );
      }
    } catch {
      setProblem('Couldn’t read it. Try again, or type the numbers in.');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!label || !possible) return;
    setBusy(true);
    setProblem(null);
    try {
      const res = await saveProduct(code, label);
      if (res.ok) {
        router.back();
        start?.onSaved(res.product);
      } else {
        setProblem(
          res.error === 'offline'
            ? 'You’re offline. Save it when you’re back.'
            : res.error === 'invalid'
              ? 'Those numbers don’t add up. Check them against the label.'
              : 'Couldn’t save it. Try again in a moment.',
        );
      }
    } catch {
      setProblem('Couldn’t save it. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  };

  // Opened from a link there is no pack to add.
  if (!start)
    return (
      <View style={styles.screen}>
        <ModalScroll>
          <Text style={type.body}>Scan a barcode first.</Text>
          <PrimaryButton label="Close" onPress={closeModal} />
        </ModalScroll>
        <ModalBar />
      </View>
    );

  const field = (
    key: 'name' | 'brand' | 'per' | 'kcal' | 'protein' | 'carbs' | 'fat',
    title: string,
    unit?: string,
  ) => (
    <View style={{ flex: 1, gap: 6 }}>
      <Text style={type.small}>{title}</Text>
      <View style={styles.input}>
        <TextInput
          value={form?.[key] ?? ''}
          onChangeText={(t) => edit({ [key]: unit ? t.replace(/[^\d.,]/g, '').slice(0, 6) : t })}
          keyboardType={unit ? 'decimal-pad' : 'default'}
          selectTextOnFocus={!!unit}
          maxLength={key === 'brand' ? 60 : 120}
          placeholder={unit ? '0' : key === 'brand' ? 'Optional' : 'What it says on the pack'}
          placeholderTextColor={color.muted}
          accessibilityLabel={unit ? `${title}, ${unit}` : title}
          style={styles.inputText}
        />
        {!!unit && <Text style={type.small}>{unit}</Text>}
      </View>
    </View>
  );

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      <ModalBar title={form ? 'Check the numbers' : 'Add this product'} />
      <View style={{ flex: 1 }}>
        <ModalScroll under={foot}>
          {form ? (
            <>
              <Display size={32}>
                Same as the <Italic>label?</Italic>
              </Display>
              {facts && <Image source={{ uri: facts.uri }} style={styles.proof} contentFit="contain" />}
              {field('name', 'Name')}
              {field('brand', 'Brand')}
              <View style={{ gap: 10 }}>
                <View style={styles.pair}>
                  {field('per', 'Numbers are for', form.unit)}
                  <View style={{ flex: 1 }}>
                    <Segmented
                      label="Unit"
                      options={[
                        ['g', 'g'],
                        ['ml', 'ml'],
                      ]}
                      value={form.unit}
                      onChange={(unit) => edit({ unit })}
                    />
                  </View>
                </View>
                <Text style={type.small}>
                  100 {form.unit}, or the weight of one serving, whichever column you copy.
                </Text>
              </View>
              <View style={styles.pair}>
                {field('kcal', 'Calories', 'kcal')}
                {field('protein', 'Protein', 'g')}
              </View>
              <View style={styles.pair}>
                {field('carbs', 'Carbs', 'g')}
                {field('fat', 'Fat', 'g')}
              </View>
              {filled && !possible && !problem && (
                <Text style={[type.small, { color: color.accent }]}>
                  Those numbers don’t add up for {form.per} {form.unit}. Check them against the label.
                </Text>
              )}
            </>
          ) : (
            <>
              <View style={{ gap: 8 }}>
                <Display size={32}>
                  Two photos and it’s <Italic>in</Italic>
                </Display>
                <Text style={[type.body, { color: color.body, lineHeight: 22 }]}>
                  We copy the name and the numbers, you check them, and the next scan finds this pack.
                </Text>
              </View>
              <View style={styles.pair}>
                <Shot title="Front of the pack" note="For the name" photo={front} disabled={busy} onTake={setFront} />
                <Shot
                  title="Nutrition facts"
                  note="Close, all in view"
                  photo={facts}
                  disabled={busy}
                  onTake={setFacts}
                />
              </View>
              <Text style={type.small}>
                Reading the photos is one AI use. Typing the numbers in is free. What’s read from the label also helps
                others who scan this pack; the photos aren’t kept.
              </Text>
            </>
          )}
          {problem && (
            <Text accessibilityRole="alert" style={[type.body, { color: color.accent }]}>
              {problem}
            </Text>
          )}
        </ModalScroll>
        <ModalFooter onHeight={setFoot}>
          {form ? (
            <>
              <PrimaryButton
                label={busy ? 'Saving…' : 'Save product'}
                disabled={!possible || busy}
                style={(!possible || busy) && { opacity: 0.4 }}
                onPress={save}
              />
              {!start.product && !busy && (
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => {
                    setProblem(null);
                    setForm(null);
                  }}
                  style={{ alignSelf: 'center' }}
                >
                  <Text style={type.link}>{read ? 'Take the photos again' : 'Take photos instead'}</Text>
                </Pressable>
              )}
            </>
          ) : (
            <>
              <PrimaryButton
                label={busy ? 'Reading the label…' : 'Read the label'}
                icon={busy ? <ActivityIndicator color={color.onInk} /> : undefined}
                disabled={!facts || busy}
                style={!facts && { opacity: 0.4 }}
                onPress={readPhotos}
              />
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                hitSlop={8}
                onPress={() => {
                  setProblem(null);
                  setForm(empty(start.name));
                }}
                style={{ alignSelf: 'center' }}
              >
                <Text style={type.link}>Type the numbers in</Text>
              </Pressable>
            </>
          )}
        </ModalFooter>
      </View>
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

function Shot({
  title,
  note,
  photo,
  disabled,
  onTake,
}: {
  title: string;
  note: string;
  photo: PickedImage | null;
  disabled: boolean;
  onTake: (p: PickedImage) => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={photo ? `${title}, taken. Take it again` : `Photograph: ${title}`}
      disabled={disabled}
      onPress={() => takePhoto().then((p) => p && onTake(p))}
      style={({ pressed }) => [styles.shot, pressed && { opacity: 0.7 }]}
    >
      {photo ? (
        <>
          <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
          <View style={styles.taken}>
            <Check size={14} color={color.onInk} />
          </View>
        </>
      ) : (
        <>
          <Camera size={24} />
          <Text style={[type.bodyMedium, { textAlign: 'center' }]}>{title}</Text>
          <Text style={[type.small, { textAlign: 'center' }]}>{note}</Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  pair: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  shot: {
    flex: 1,
    height: 200,
    borderRadius: 24,
    overflow: 'hidden',
    padding: 14,
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.surface,
  },
  taken: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.mark,
  },
  proof: { height: 220, borderRadius: 24, backgroundColor: color.surface },
  input: {
    height: 52,
    paddingHorizontal: 18,
    borderRadius: 26,
    backgroundColor: color.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  inputText: { flex: 1, height: 52, fontFamily: font.body, fontSize: 16, color: color.ink },
});
