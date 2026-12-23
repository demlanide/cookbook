import * as Clipboard from 'expo-clipboard';
import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { parseRecipeUrl, SOURCE_LABEL, type Recipe, type RecipeDraft } from '@dinnershelf/shared';

import { Camera, Check, Close, Link as LinkIcon, Pencil, Phone, Plus, Warning } from '@/components/icons';
import { useAiConsent } from '@/components/ai-consent';
import { ModalBar, ModalFooter, ModalScroll } from '@/components/modal';
import { PhotoImport, type PhotoKind } from '@/components/photo-import';
import { CollectionPicker } from '@/components/collection-picker';
import { LimitSheet } from '@/components/limit-sheet';
import { RecipeArt } from '@/components/recipe-art';
import { Display, Italic, PrimaryButton } from '@/components/ui';
import { addRecipeToCollections, findRecipeBySourceUrl, insertRecipe, listCollections, listRecipes } from '@/db/repo';
import { useDbQuery } from '@/db/use-db-query';
import { date, num, rich, t, tn } from '@/i18n';
import { OfflineError, startImportJob } from '@/lib/api';
import {
  followJob,
  forgetJob,
  localJobId,
  rememberJob,
  saveImported,
  swapJob,
  unfollowJob,
  waitForJob,
} from '@/lib/import-jobs';
import { clearSharedImages, peekSharedImages } from '@/lib/shared-images';
import { recipeMeta, sourceLabel } from '@/lib/format';
import { publishImport } from '@/lib/discover';
import { saveCoverImage } from '@/lib/images';
import { IMPORT_PROBLEMS, type ImportProblem } from '@/lib/import-errors';
import { listQueue, queueLink, unqueueLink } from '@/lib/plan';
import { takePhoto, type PickedImage } from '@/lib/photos';
import { track } from '@/lib/events';
import { color, font, type } from '@/theme';
import { Line } from '@/components/line';

type Phase =
  | { kind: 'idle' }
  | { kind: 'reading'; url: string }
  | {
      kind: 'found';
      draft: RecipeDraft;
      thumbnailUrl: string | null;
      shared?: { rcpId: string; version: number };
    }
  | { kind: 'error'; problem: ImportProblem; url: string }
  | { kind: 'duplicate'; existing: Recipe; url: string }
  | { kind: 'limit'; url: string; limit: number; resetsAt: string };

export default function ImportScreen() {
  const db = useSQLiteContext();
  const [foot, setFoot] = useState(100);
  const collections = useDbQuery(listCollections, []) ?? [];
  const queue = useDbQuery(listQueue, []) ?? [];
  // dinnershelf://import?url=… (from the share extension or a deep link) starts reading right away.
  const {
    url: sharedUrl,
    mode: startMode,
    collectionId,
  } = useLocalSearchParams<{ url?: string; mode?: 'photos' | 'cookbook'; collectionId?: string }>();
  const [text, setText] = useState(sharedUrl ?? '');
  const [phase, setPhase] = useState<Phase>(() => phaseFor(sharedUrl));
  // A new shared link while the screen is open replaces the old one.
  const [seenUrl, setSeenUrl] = useState(sharedUrl);
  if (sharedUrl !== seenUrl) {
    setSeenUrl(sharedUrl);
    setText(sharedUrl ?? '');
    setPhase(phaseFor(sharedUrl));
  }
  // Opened from a collection: new recipes go into it unless unticked.
  const [picked, setPicked] = useState<Set<string>>(() => new Set(collectionId ? [collectionId] : []));
  // Screenshots shared from Photos or another app open the screenshot tab with them.
  const [mode, setMode] = useState<'link' | 'photos'>(() => (startMode ? 'photos' : 'link'));
  // Screenshots shared from Android's Share menu arrive with mode=photos.
  const [photos, setPhotos] = useState<{ kind: PhotoKind; seed: PickedImage[]; run: number }>(() => ({
    kind: startMode === 'cookbook' ? 'cookbook' : 'screenshots',
    seed: startMode === 'photos' ? peekSharedImages() : [],
    run: 0,
  }));
  useEffect(() => clearSharedImages(), []);
  const [saving, setSaving] = useState(false);
  // Opened from a collection: saved recipes that aren't in any collection yet, one tap to add.
  const recipes = useDbQuery(listRecipes, []) ?? [];
  const [added, setAdded] = useState<Set<string>>(() => new Set());
  const unsorted = collectionId ? recipes.filter((r) => r.collectionIds.length === 0 || added.has(r.id)) : [];
  const addExisting = async (recipeId: string) => {
    if (!collectionId || added.has(recipeId)) return;
    setAdded((prev) => new Set(prev).add(recipeId));
    await addRecipeToCollections(db, recipeId, [collectionId]);
  };
  // Ignore a server answer that arrives after the person moved on to another link.
  const runId = useRef(0);
  // The link the server is reading for this screen. Closing the screen doesn't drop it: the
  // server keeps reading, and the ImportRunner saves it to the Library when it's ready.
  const inflight = useRef<{ id: string; url: string } | null>(null);
  const closed = useRef(false);
  const pickedNow = useRef(picked);
  useEffect(() => {
    pickedNow.current = picked;
  }, [picked]);
  useEffect(
    () => () => {
      closed.current = true;
      const job = inflight.current;
      // A link not yet handed over stays followed: lookUp hands it to the collector once the server answers.
      if (job)
        void rememberJob(db, job.id, job.url, [...pickedNow.current]).finally(
          () => !job.id.startsWith('local:') && unfollowJob(job.id),
        );
    },
    [db],
  );
  // Nothing goes to the AI before the person allows it.
  const ai = useAiConsent();

  const read = (input: string, opts: { allowDuplicate?: boolean } = {}) => {
    const url = normalize(input);
    if (!url) {
      runId.current++;
      setPhase({ kind: 'error', problem: 'invalid_link', url: input });
      return;
    }
    lookUp(url, opts);
  };

  /** Duplicate check, then the server. Every state change happens after an await. */
  const lookUp = async (url: string, opts: { allowDuplicate?: boolean } = {}) => {
    const id = ++runId.current;
    if (!opts.allowDuplicate) {
      const existing = await findRecipeBySourceUrl(db, url);
      if (existing) {
        setPicked(new Set(existing.collectionIds));
        setPhase({ kind: 'duplicate', existing, url });
        return;
      }
    }
    if (!(await ai.ensure())) {
      // "Not now": the link stays in the field, nothing is sent.
      if (id === runId.current) setPhase({ kind: 'idle' });
      return;
    }
    if (id !== runId.current) return;
    setPhase({ kind: 'reading', url });
    // Remembered before it's sent, so closing the screen keeps the link even if the server doesn't answer.
    const localId = localJobId();
    followJob(localId);
    inflight.current = { id: localId, url };
    await rememberJob(db, localId, url, [...pickedNow.current]);
    let jobId: string | null = null;
    try {
      let job;
      try {
        job = await startImportJob(url);
      } catch (err) {
        // Closed meanwhile: the ImportRunner sends it when the server is back.
        if (closed.current) {
          unfollowJob(localId);
          return;
        }
        await forgetJob(db, localId);
        unfollowJob(localId);
        throw err;
      }
      let res = job.result ?? null;
      if (job.status !== 'done') {
        jobId = job.id;
        followJob(job.id);
        await swapJob(db, localId, job.id);
        unfollowJob(localId);
        if (inflight.current?.id === localId) inflight.current = { id: job.id, url };
        // Closed while it was being handed over: the ImportRunner takes it from here.
        if (closed.current) {
          await rememberJob(db, job.id, url, [...pickedNow.current]);
          unfollowJob(job.id);
          return;
        }
        res = await waitForJob(job.id, () => closed.current || id !== runId.current);
        // Closed meanwhile: the ImportRunner saves it when it's ready.
        if (closed.current) return;
        if (inflight.current?.id === job.id) inflight.current = null;
        unfollowJob(job.id);
        // Another link took this screen's place: this one carries on and the ImportRunner saves it.
        // (Clearing the field already forgot it.)
        if (id === runId.current) await forgetJob(db, job.id);
      } else {
        // Answered at once (known recipe, limit): nothing left to collect.
        await forgetJob(db, localId);
        unfollowJob(localId);
        if (inflight.current?.id === localId) inflight.current = null;
        if (closed.current && res?.ok) await saveImported(db, res, [...pickedNow.current]);
        if (closed.current) return;
      }
      if (id !== runId.current) return;
      if (!res) {
        setPhase({ kind: 'error', problem: 'failed', url });
        return;
      }
      if (!res.ok && res.error === 'limit') {
        await queueLink(db, url);
        setPhase({ kind: 'limit', url, limit: res.limit ?? 10, resetsAt: res.resetsAt ?? new Date().toISOString() });
        return;
      }
      if (!res.ok) {
        setPhase({ kind: 'error', problem: res.error, url });
        return;
      }
      // A short link can resolve to a post that is already saved.
      const existing =
        !opts.allowDuplicate && res.draft.source.url ? await findRecipeBySourceUrl(db, res.draft.source.url) : null;
      if (existing) {
        setPicked(new Set(existing.collectionIds));
        setPhase({ kind: 'duplicate', existing, url });
      } else {
        setPhase({ kind: 'found', draft: res.draft, thumbnailUrl: res.thumbnailUrl, shared: res.shared });
      }
    } catch (err) {
      // The server still has it: leave it to the ImportRunner.
      if (jobId) unfollowJob(jobId);
      if (inflight.current?.id === jobId) inflight.current = null;
      if (id !== runId.current) return;
      setPhase({ kind: 'error', problem: err instanceof OfflineError ? 'offline' : 'failed', url });
    }
  };

  useEffect(() => {
    const url = sharedUrl ? normalize(sharedUrl) : null;
    if (url) lookUp(url);
    // Only for the link the screen was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedUrl]);

  const scanCookbook = async () => {
    const photo = await takePhoto();
    if (!photo) return;
    runId.current++;
    setPhotos((p) => ({ kind: 'cookbook', seed: [photo], run: p.run + 1 }));
    setMode('photos');
  };

  const paste = async () => {
    const clip = (await Clipboard.getStringAsync()).trim();
    if (!clip) return;
    setText(clip);
    read(clip);
  };

  const clear = () => {
    // Clearing the link is the way to drop it; closing the screen keeps it going.
    const job = inflight.current;
    if (job) void forgetJob(db, job.id);
    inflight.current = null;
    runId.current++;
    setText('');
    setPhase({ kind: 'idle' });
  };

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const save = async () => {
    if (phase.kind !== 'found' || saving) return;
    setSaving(true);
    try {
      const id = randomUUID();
      const imageUri = await saveCoverImage(phase.thumbnailUrl, id);
      await insertRecipe(db, phase.draft, { id, imageUri, collectionIds: [...picked], shared: phase.shared });
      track('recipe_saved', { rcpId: phase.shared?.rcpId });
      publishImport(db, phase.draft.source.url);
      if (seenUrl) unqueueLink(db, normalize(seenUrl) ?? seenUrl);
      unqueueLink(db, normalize(text) ?? text);
      router.replace(`/recipe/${id}`);
    } finally {
      setSaving(false);
    }
  };

  const openExisting = async () => {
    if (phase.kind !== 'duplicate') return;
    await addRecipeToCollections(db, phase.existing.id, [...picked]);
    router.replace(`/recipe/${phase.existing.id}`);
  };

  const pickedNames = collections.filter((c) => picked.has(c.id)).map((c) => c.name);
  const busy = phase.kind === 'reading';

  const top = (
    <View style={styles.top}>
      <Display size={38} fit>
        {rich(
          mode === 'link'
            ? t('Save from *a link*')
            : photos.kind === 'cookbook'
              ? t('Save from *a cookbook*')
              : t('Save from *screenshots*'),
          (s) => (
            <Italic>{s}</Italic>
          ),
        )}
      </Display>
      <View accessibilityRole="tablist" style={styles.segment}>
        <SegmentTab
          label={t('Link')}
          icon={<LinkIcon size={15} color={mode === 'link' ? color.onTonal : color.muted} />}
          on={mode === 'link'}
          onPress={() => setMode('link')}
        />
        <SegmentTab
          label={t('Screenshot')}
          icon={<Phone size={15} color={mode === 'photos' ? color.onTonal : color.muted} />}
          on={mode === 'photos'}
          onPress={() => {
            runId.current++;
            setPhotos((p) =>
              p.kind === 'screenshots' && mode === 'photos' ? p : { kind: 'screenshots', seed: [], run: p.run + 1 },
            );
            setMode('photos');
          }}
        />
      </View>
    </View>
  );

  return (
    <View style={styles.screen}>
      <ModalBar title={t('New recipe')} />
      {mode === 'photos' ? (
        <PhotoImport
          key={photos.run}
          kind={photos.kind}
          initialImages={photos.seed}
          collections={collections}
          picked={picked}
          onToggle={toggle}
          top={top}
        />
      ) : (
        <>
          <ModalScroll under={foot}>
            {top}
            <View style={[styles.field, (phase.kind !== 'idle' || text) && styles.fieldActive]}>
              <TextInput
                value={text}
                onChangeText={setText}
                onSubmitEditing={() => text.trim() && read(text)}
                placeholder={t('Paste a TikTok, Instagram or web link')}
                placeholderTextColor={color.muted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                returnKeyType="go"
                editable={!busy}
                accessibilityLabel={t('Recipe link')}
                style={styles.input}
              />
              {text ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('Clear link')}
                  onPress={clear}
                  style={styles.clearBtn}
                >
                  <Close size={12} strokeWidth={2.4} />
                </Pressable>
              ) : (
                <Pressable accessibilityRole="button" onPress={paste} style={styles.pasteBtn}>
                  <Line style={styles.pasteText}>{t('Paste')}</Line>
                </Pressable>
              )}
            </View>

            {phase.kind === 'idle' && (
              <>
                <Text style={styles.hint}>
                  {t(
                    'Copy a link in TikTok, Instagram, YouTube or any recipe site, then tap Paste. We find the recipe for you.',
                  )}
                </Text>
                {queue.length > 0 && (
                  <View style={styles.queue}>
                    <Line style={type.source}>
                      {t('Waiting in your queue')} · {queue.length}
                    </Line>
                    {queue.map((q) => (
                      <View key={q} style={styles.queueRow}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t('Import {url}', { url: q })}
                          onPress={() => {
                            setText(q);
                            read(q);
                          }}
                          style={{ flex: 1 }}
                        >
                          <Text style={[type.bodyMedium, { fontSize: 14 }]} numberOfLines={1}>
                            {q.replace(/^https?:\/\/(www\.)?/, '')}
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t('Remove {url} from the queue', { url: q })}
                          hitSlop={8}
                          onPress={() => unqueueLink(db, q)}
                        >
                          <Close size={12} strokeWidth={2.4} />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                )}
                {unsorted.length > 0 && (
                  <View style={{ gap: 4 }}>
                    <Line style={type.source}>{t('From your library · not in a collection')}</Line>
                    {unsorted.map((r) => {
                      const on = added.has(r.id);
                      return (
                        <Pressable
                          key={r.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected: on }}
                          accessibilityLabel={
                            on ? t('{title}, added', { title: r.title }) : t('Add {title}', { title: r.title })
                          }
                          onPress={() => addExisting(r.id)}
                          style={styles.libraryRow}
                        >
                          <RecipeArt imageUri={r.imageUri} tone={r.tone} style={styles.libraryThumb} />
                          <View style={{ flex: 1, gap: 2 }}>
                            <Line style={type.source}>{sourceLabel(r)}</Line>
                            <Text style={styles.libraryTitle} numberOfLines={2}>
                              {r.title}
                            </Text>
                          </View>
                          <View style={[styles.addCircle, on && { backgroundColor: color.tonal }]}>
                            {on ? <Check size={14} color={color.onTonal} /> : <Plus size={14} />}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
                <View>
                  <OtherWay
                    icon={<Camera size={20} />}
                    label={t('Scan a cookbook page')}
                    note={t('Take a photo, we type it up')}
                    onPress={scanCookbook}
                  />
                  <OtherWay
                    icon={<Pencil size={20} />}
                    label={t('Type it in')}
                    note={t('Your own or family recipes')}
                    onPress={() => router.replace('/recipe/new')}
                    last
                  />
                </View>
              </>
            )}
            {phase.kind === 'reading' && <Reading url={phase.url} into={pickedNames} />}
            {phase.kind === 'found' && <Found draft={phase.draft} thumbnailUrl={phase.thumbnailUrl} />}
            {phase.kind === 'error' && <Problem problem={phase.problem} />}
            {phase.kind === 'duplicate' && <Duplicate existing={phase.existing} />}

            {(phase.kind === 'found' || phase.kind === 'duplicate' || phase.kind === 'idle' || busy) && (
              <CollectionPicker
                collections={collections}
                picked={picked}
                onToggle={toggle}
                label={phase.kind === 'duplicate' ? t('Also add to') : t('Save to collections')}
              />
            )}
          </ModalScroll>

          <ModalFooter onHeight={setFoot}>
            {phase.kind === 'found' && (
              <PrimaryButton
                label={saving ? t('Saving…') : saveToLabel(pickedNames)}
                onPress={save}
                disabled={saving}
              />
            )}
            {phase.kind === 'duplicate' && (
              <>
                <PrimaryButton label={t('Open my recipe')} onPress={openExisting} />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => read(phase.url, { allowDuplicate: true })}
                  hitSlop={8}
                >
                  <Line style={[type.link, { textAlign: 'center' }]}>{t('Save a separate copy anyway')}</Line>
                </Pressable>
              </>
            )}
            {phase.kind === 'error' && (
              <PrimaryButton
                label={IMPORT_PROBLEMS[phase.problem].retry ? t('Try again') : t('Paste another link')}
                onPress={() => (IMPORT_PROBLEMS[phase.problem].retry ? read(phase.url) : clear())}
              />
            )}
            {phase.kind === 'limit' && <PrimaryButton label={t('Paste another link')} onPress={clear} />}
            {busy && (
              <View style={styles.busyBtn}>
                <Line style={styles.busyText}>{t('Reading…')}</Line>
              </View>
            )}
            {phase.kind === 'idle' && <PrimaryButton label={t('Paste link')} onPress={paste} />}
          </ModalFooter>
        </>
      )}
      <LimitSheet
        visible={phase.kind === 'limit'}
        onClose={clear}
        limit={phase.kind === 'limit' ? phase.limit : 10}
        resetsAt={phase.kind === 'limit' ? phase.resetsAt : new Date().toISOString()}
        queuedUrl={phase.kind === 'limit' ? phase.url : null}
      />
      {ai.sheet}
    </View>
  );
}

function SegmentTab({
  label,
  icon,
  on,
  onPress,
}: {
  label: string;
  icon: React.ReactNode;
  on: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[styles.segTab, on && { backgroundColor: color.tonal }]}
    >
      {icon}
      <Line style={[styles.segLabel, on && { color: color.onTonal }]}>{label}</Line>
    </Pressable>
  );
}

function OtherWay({
  icon,
  label,
  note,
  onPress,
  last,
}: {
  icon: React.ReactNode;
  label: string;
  note: string;
  onPress: () => void;
  last?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.otherRow, last && { borderBottomWidth: 0 }]}>
      {icon}
      <View style={{ flex: 1, gap: 1 }}>
        <Line style={type.bodyMedium}>{label}</Line>
        <Line style={type.small}>{note}</Line>
      </View>
    </Pressable>
  );
}

function phaseFor(sharedUrl: string | undefined): Phase {
  if (!sharedUrl) return { kind: 'idle' };
  return normalize(sharedUrl)
    ? { kind: 'reading', url: sharedUrl }
    : { kind: 'error', problem: 'invalid_link', url: sharedUrl };
}

function normalize(input: string): string | null {
  try {
    return parseRecipeUrl(input).href;
  } catch {
    return null;
  }
}

/** The save button: the collections by name, or how many there are. */
function saveToLabel(names: string[]): string {
  if (names.length === 0) return t('Save to Library');
  if (names.length === 1) return t('Save to {name}', { name: names[0] });
  if (names.length === 2) return t('Save to {a} & {b}', { a: names[0], b: names[1] });
  return tn(names.length, 'Save to {n} collection', 'Save to {n} collections');
}

/** What closing the screen does while the server reads, with where the recipe will go. */
function closeNote(names: string[]): string {
  if (names.length === 0) return t('You can close this. We’ll save it to your Library when it’s ready.');
  if (names.length === 1)
    return t('You can close this. We’ll save it to your Library and {name} when it’s ready.', { name: names[0] });
  if (names.length === 2)
    return t('You can close this. We’ll save it to your Library and {a} & {b} when it’s ready.', {
      a: names[0],
      b: names[1],
    });
  return tn(
    names.length,
    'You can close this. We’ll save it to your Library and {n} collection when it’s ready.',
    'You can close this. We’ll save it to your Library and {n} collections when it’s ready.',
  );
}

/** Rough stages so a minute-long video read doesn't look stuck. The server doesn't report progress yet. */
const READING_HINTS: [after: number, label: string][] = [
  [0, t('Reading the post…')],
  [8, t('Looking for the recipe in the caption…')],
  [16, t('Watching the video for ingredients…')],
  [45, t('Almost there. Videos take a minute…')],
];

function Reading({ url, into }: { url: string; into: string[] }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  const hint = [...READING_HINTS].reverse().find(([after]) => seconds >= after)![1];
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <View style={[styles.thumb, { backgroundColor: color.line, alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator color={color.ink} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <Line style={styles.status}>{hint}</Line>
        <Text style={type.small} numberOfLines={2}>
          {url.replace(/^https:\/\/(www\.)?/, '')}
        </Text>
        <Text style={[type.small, { color: color.body, paddingTop: 2 }]}>{closeNote(into)}</Text>
      </View>
    </View>
  );
}

function Found({ draft, thumbnailUrl }: { draft: RecipeDraft; thumbnailUrl: string | null }) {
  const meta = [
    draft.source.author,
    draft.totalMinutes ? t('{n} min', { n: draft.totalMinutes }) : null,
    draft.nutrition ? t('{n} kcal', { n: num(draft.nutrition.kcal) }) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <View style={styles.card}>
      <RecipeArt imageUri={thumbnailUrl} tone="#C98F6B" style={styles.thumb} />
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Check size={12} />
          <Line style={styles.status}>{t('Recipe found')}</Line>
        </View>
        <Text style={styles.foundTitle} numberOfLines={3}>
          {draft.title}
        </Text>
        <Line style={type.small}>{meta}</Line>
        <Line style={type.small}>
          {[
            tn(draft.ingredients.length, '{n} ingredient', '{n} ingredients'),
            tn(draft.steps.length, '{n} step', '{n} steps'),
            t(SOURCE_LABEL[draft.source.platform]),
          ].join(' · ')}
        </Line>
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
      <Display size={26}>{p.title}</Display>
      <Text style={styles.problemBody}>{p.body}</Text>
    </View>
  );
}

function Duplicate({ existing }: { existing: Recipe }) {
  const saved = date(existing.createdAt, { month: 'short', day: 'numeric' });
  return (
    <View style={{ gap: 14 }}>
      <Display fit size={30}>
        {rich(t('You saved *this one*'), (s) => (
          <Italic>{s}</Italic>
        ))}
      </Display>
      <View style={[styles.card, styles.cardOutlined]}>
        <RecipeArt imageUri={existing.imageUri} tone={existing.tone} style={styles.dupThumb} />
        <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
          <Line style={type.source}>{t('In your library')}</Line>
          <Text style={styles.foundTitle} numberOfLines={3}>
            {existing.title}
          </Text>
          <Line style={type.small}>
            {t('Saved {date}', { date: saved })}
            {recipeMeta(existing) ? ` · ${recipeMeta(existing)}` : ''}
            {existing.cookedCount ? `\n${tn(existing.cookedCount, 'Cooked {n} time', 'Cooked {n} times')}` : ''}
          </Line>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  queue: { padding: 14, borderRadius: 20, backgroundColor: color.surface, gap: 6 },
  queueRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 36 },
  screen: { flex: 1, backgroundColor: color.bg },
  top: { gap: 18 },
  segment: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: color.borderSoft,
  },
  segTab: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  segLabel: { fontFamily: font.medium, fontSize: 14, color: color.muted },
  otherRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 60,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  field: {
    height: 54,
    borderRadius: 27,
    backgroundColor: color.surface,
    borderWidth: 1.5,
    borderColor: color.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 16,
    paddingRight: 6,
  },
  fieldActive: { borderColor: color.ink },
  input: { flex: 1, minWidth: 0, fontFamily: font.body, fontSize: 15, color: color.ink, paddingVertical: 0 },
  clearBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: color.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pasteBtn: {
    height: 42,
    paddingHorizontal: 18,
    borderRadius: 21,
    backgroundColor: color.tonal,
    justifyContent: 'center',
  },
  pasteText: { fontFamily: font.medium, fontSize: 14, color: color.onTonal },
  hint: {
    padding: 18,
    borderRadius: 22,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: color.borderStrong,
    fontFamily: font.body,
    fontSize: 14,
    lineHeight: 21,
    color: color.muted,
  },
  card: {
    padding: 10,
    borderRadius: 22,
    backgroundColor: color.surface,
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  cardOutlined: { backgroundColor: color.bg, borderWidth: 1.5, borderColor: color.ink },
  thumb: { width: 96, height: 120, borderRadius: 14 },
  dupThumb: {
    width: 88,
    height: 108,
    borderTopLeftRadius: 44,
    borderTopRightRadius: 44,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
  },
  status: { fontFamily: font.semibold, fontSize: 12, color: color.ink },
  foundTitle: { fontFamily: font.display, fontSize: 21, lineHeight: 26, color: color.ink },
  problem: { padding: 20, borderRadius: 24, backgroundColor: color.surface, gap: 8 },
  problemBody: { fontFamily: font.body, fontSize: 14, lineHeight: 21, color: color.body },
  busyBtn: {
    height: 56,
    borderRadius: 28,
    backgroundColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  busyText: { fontFamily: font.medium, fontSize: 16, color: color.muted },
  libraryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: color.borderSoft,
  },
  libraryThumb: { width: 52, height: 52, borderRadius: 14 },
  libraryTitle: { fontFamily: font.display, fontSize: 17, lineHeight: 21, color: color.ink },
  addCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
