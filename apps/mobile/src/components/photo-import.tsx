import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAiConsent } from '@/components/ai-consent';
import { CollectionPicker } from '@/components/collection-picker';
import { Check, Close, Plus, Warning } from '@/components/icons';
import { ModalFooter, ModalScroll } from '@/components/modal';
import { Display, PrimaryButton } from '@/components/ui';
import type { CollectionWithCount } from '@/db/repo';
import { LimitSheet } from '@/components/limit-sheet';
import { t, tn } from '@/i18n';
import { importFromImages, OfflineError } from '@/lib/api';
import { putDraft } from '@/lib/draft-store';
import { IMPORT_PROBLEMS, type ImportProblem } from '@/lib/import-errors';
import { MAX_SCREENSHOTS, pickScreenshots, toUploadJpeg, type PickedImage } from '@/lib/photos';
import { color, font, space, type } from '@/theme';
import { Line } from './line';

export type PhotoKind = 'screenshots' | 'cookbook';

type Phase =
  | { kind: 'choosing' }
  | { kind: 'reading' }
  | { kind: 'error'; problem: ImportProblem }
  | { kind: 'limit'; limit: number; resetsAt: string };

/**
 * Screenshots of a post (caption, comments) or a photo of a cookbook page → the server reads
 * them → the editor opens to check the result before saving.
 */
export function PhotoImport({
  kind,
  initialImages,
  collections,
  picked,
  onToggle,
  top,
}: {
  kind: PhotoKind;
  initialImages: PickedImage[];
  collections: CollectionWithCount[];
  picked: Set<string>;
  onToggle: (id: string) => void;
  /** What the import screen shows above, scrolling along. */
  top: ReactNode;
}) {
  const [images, setImages] = useState<PickedImage[]>(initialImages);
  const [phase, setPhase] = useState<Phase>(() =>
    kind === 'cookbook' && initialImages.length ? { kind: 'reading' } : { kind: 'choosing' },
  );
  const runId = useRef(0);
  const [foot, setFoot] = useState(100);
  // Nothing goes to the AI before the person allows it.
  const ai = useAiConsent();

  const addMore = async () => {
    const more = await pickScreenshots(MAX_SCREENSHOTS - images.length);
    if (more.length) setImages((prev) => [...prev, ...more].slice(0, MAX_SCREENSHOTS));
  };

  const read = async (list: PickedImage[]) => {
    const id = ++runId.current;
    setPhase({ kind: 'reading' });
    await readImages(list, id);
  };

  /** Uploads and waits for the server; state changes only after an await. */
  const readImages = async (list: PickedImage[], id: number) => {
    if (!(await ai.ensure())) {
      // "Not now": the photos stay, nothing is sent.
      if (id === runId.current) setPhase({ kind: 'choosing' });
      return;
    }
    if (id !== runId.current) return;
    try {
      const jpegs = await Promise.all(list.map((img) => toUploadJpeg(img)));
      const res = await importFromImages(kind, jpegs);
      if (id !== runId.current) return;
      if (!res.ok && res.error === 'limit') {
        setPhase({ kind: 'limit', limit: res.limit ?? 10, resetsAt: res.resetsAt ?? new Date().toISOString() });
        return;
      }
      if (!res.ok) {
        setPhase({ kind: 'error', problem: res.error === 'no_recipe' ? 'no_recipe_images' : res.error });
        return;
      }
      const key = putDraft({ draft: res.draft, coverUri: null, collectionIds: [...picked] });
      router.replace({ pathname: '/recipe/new', params: { draft: key } });
    } catch (err) {
      if (id !== runId.current) return;
      setPhase({ kind: 'error', problem: err instanceof OfflineError ? 'offline' : 'failed' });
    }
  };

  // A cookbook photo taken from the link tab starts reading right away.
  useEffect(() => {
    if (kind === 'cookbook' && initialImages.length) readImages(initialImages, ++runId.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <ModalScroll under={foot}>
        {top}
        {phase.kind === 'reading' ? (
          <Reading images={images} kind={kind} />
        ) : (
          <>
            {images.length === 0 ? (
              <Pressable accessibilityRole="button" onPress={addMore} style={styles.empty}>
                <Plus size={22} strokeWidth={1.6} />
                <Line style={styles.emptyTitle}>{t('Add screenshots')}</Line>
                <Text style={styles.emptyNote}>
                  {t('The caption and a comment with the recipe work well together. Up to {n}.', {
                    n: MAX_SCREENSHOTS,
                  })}
                </Text>
              </Pressable>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -space.gutter }}
                contentContainerStyle={{ paddingHorizontal: space.gutter, gap: 10 }}
              >
                {images.map((img, i) => (
                  <View key={img.uri} style={styles.shot}>
                    <Image source={{ uri: img.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('Remove screenshot {n}', { n: i + 1 })}
                      onPress={() => setImages((prev) => prev.filter((p) => p.uri !== img.uri))}
                      style={styles.shotRemove}
                    >
                      <Close size={10} strokeWidth={2.6} />
                    </Pressable>
                  </View>
                ))}
                {kind === 'screenshots' && images.length < MAX_SCREENSHOTS && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('Add more screenshots')}
                    onPress={addMore}
                    style={[styles.shot, styles.shotAdd]}
                  >
                    <Plus size={18} strokeWidth={1.6} />
                  </Pressable>
                )}
              </ScrollView>
            )}

            {phase.kind === 'error' && <Problem problem={phase.problem} />}

            <CollectionPicker
              collections={collections}
              picked={picked}
              onToggle={onToggle}
              label={t('Save to collections')}
            />
            <Line style={type.small}>{t('You check the recipe before it’s saved.')}</Line>
          </>
        )}
      </ModalScroll>

      <ModalFooter onHeight={setFoot}>
        {phase.kind === 'reading' ? (
          <View style={styles.busyBtn}>
            <Line style={styles.busyText}>{t('Reading…')}</Line>
          </View>
        ) : images.length ? (
          <PrimaryButton
            label={
              kind === 'cookbook'
                ? t('Read photo')
                : images.length > 1
                  ? tn(images.length, 'Read {n} screenshot', 'Read {n} screenshots')
                  : t('Read screenshot')
            }
            onPress={() => read(images)}
          />
        ) : (
          <PrimaryButton label={t('Choose screenshots')} onPress={addMore} />
        )}
      </ModalFooter>
      <LimitSheet
        visible={phase.kind === 'limit'}
        onClose={() => setPhase({ kind: 'choosing' })}
        limit={phase.kind === 'limit' ? phase.limit : 10}
        resetsAt={phase.kind === 'limit' ? phase.resetsAt : new Date().toISOString()}
      />
      {ai.sheet}
    </>
  );
}

const STEPS: [label: string, done: string][] = [
  [t('Reading text'), t('Caption, ingredient lines and steps')],
  [t('Building the recipe'), t('Matching amounts to ingredients')],
  [t('Calculating nutrition'), t('Calories and macros per serving')],
];

/** The server answers in one go; these stages are paced to look like what it does. */
function Reading({ images, kind }: { images: PickedImage[]; kind: PhotoKind }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 2500);
    return () => clearInterval(timer);
  }, []);
  return (
    <View style={{ gap: 22 }} accessibilityLiveRegion="polite">
      <Display size={30} fit>
        {kind === 'cookbook'
          ? t('Reading the page')
          : images.length > 1
            ? t('Reading your screenshots')
            : t('Reading your screenshot')}
      </Display>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {images.slice(0, 3).map((img) => (
          <View key={img.uri} style={[styles.shot, { width: 72, height: 146 }]}>
            <Image source={{ uri: img.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
          </View>
        ))}
      </View>
      <View>
        {STEPS.map(([label, done], i) => {
          const state = i < step ? 'done' : i === step ? 'now' : 'next';
          return (
            <View key={label} style={styles.stepLine}>
              <View
                style={[
                  styles.dot,
                  state === 'done' ? styles.dotDone : state === 'now' ? styles.dotNow : styles.dotNext,
                ]}
              >
                {state === 'done' && <Check size={11} color={color.onInk} strokeWidth={3} />}
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <Line style={[type.bodyMedium, state === 'next' && { color: color.muted, fontFamily: font.body }]}>
                  {label}
                </Line>
                <Line style={type.small}>
                  {state === 'next' ? t('Waiting') : state === 'now' ? t('In progress…') : done}
                </Line>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function Problem({ problem }: { problem: ImportProblem }) {
  const p = IMPORT_PROBLEMS[problem];
  return (
    <View accessibilityRole="alert" style={styles.problem}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Warning size={14} color={color.accent} strokeWidth={2} />
        <Line style={type.source}>{p.tag}</Line>
      </View>
      <Display size={24}>{p.title}</Display>
      <Text style={styles.problemBody}>{p.body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: {
    minHeight: 180,
    padding: 20,
    borderRadius: 24,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: color.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyTitle: { fontFamily: font.medium, fontSize: 16, color: color.ink },
  emptyNote: { fontFamily: font.body, fontSize: 13, lineHeight: 19, color: color.muted, textAlign: 'center' },
  shot: { width: 96, height: 196, borderRadius: 12, overflow: 'hidden', backgroundColor: color.surface },
  shotAdd: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: color.borderStrong,
  },
  shotRemove: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: color.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  problem: { padding: 20, borderRadius: 24, backgroundColor: color.surface, gap: 8 },
  problemBody: { fontFamily: font.body, fontSize: 14, lineHeight: 21, color: color.body },
  stepLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  dot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  dotDone: { backgroundColor: color.mark },
  dotNow: { borderWidth: 2, borderColor: color.accent },
  dotNext: { borderWidth: 1.5, borderColor: color.borderStrong },
  busyBtn: {
    height: 56,
    borderRadius: 28,
    backgroundColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  busyText: { fontFamily: font.medium, fontSize: 16, color: color.muted },
});
