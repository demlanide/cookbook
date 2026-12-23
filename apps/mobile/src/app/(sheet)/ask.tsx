import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  SLOT_LABEL,
  addDays,
  dayKey,
  foodTotals,
  parseDay,
  slotForTime,
  type AssistantAnswer,
} from '@dinnershelf/shared';

import { useAiConsent } from '@/components/ai-consent';
import { DiscoverArt } from '@/components/discover-cards';
import { Glass } from '@/components/glass';
import { useHealthConsent } from '@/components/health-consent';
import { ArrowUp, Camera, ChevronRight, Close } from '@/components/icons';
import { LimitSheet } from '@/components/limit-sheet';
import { ModalBar, ModalDock, ModalScroll, SCROLL_TOP, cross } from '@/components/modal';
import { RecipeArt } from '@/components/recipe-art';
import { Display, Eyebrow, Italic, PrimaryButton, SecondaryButton } from '@/components/ui';
import { addManualItem } from '@/db/groceries';
import { listMeals, quickAdd, removeMeal } from '@/db/meals';
import { insertRecipe, listCollections, listRecipes } from '@/db/repo';
import { getSettings, saveSettings, setWater } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { capital, date, num, rich, t, tn } from '@/i18n';
import { askAssistant } from '@/lib/api';
import {
  addMessage,
  clearMessages,
  historyFor,
  localIntent,
  removeMessages,
  takeOver,
  updateCard,
  updateMessage,
  useAskMessages,
  type AskCard,
  type AskMessage,
  type AskRequest,
} from '@/lib/ask';
import { fetchList, useRemote } from '@/lib/discover';
import { searchText } from '@/lib/library-search';
import { pickPhoto, takePhoto, toUploadJpeg, type PickedImage } from '@/lib/photos';
import { useKeyboardOverlap } from '@/lib/use-keyboard';
import { ingredientAmount } from '@/lib/format';
import { color, font, type } from '@/theme';
import { Line } from '@/components/line';

const EXAMPLES = [
  t('2 eggs, toast and an oat latte'),
  t('Something with chicken'),
  t('Create a 20-minute pasta for two'),
  t('How many calories do I have left?'),
];

/**
 * "Ask anything": the chat behind the field on Library and Meals. The server says what the person
 * meant; everything it leads to (the log, the list, the library) happens here, on the phone.
 */
export default function AskScreen() {
  const db = useSQLiteContext();
  const [dock, setDock] = useState(90);
  const messages = useAskMessages();
  const settings = useDbQuery(getSettings, []);
  const ai = useAiConsent(true);
  const health = useHealthConsent(settings);
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<PickedImage | null>(null);
  const [limit, setLimit] = useState<{ limit: number; resetsAt: string } | null>(null);
  const root = useRef<ComponentRef<typeof View>>(null);
  const keyboard = useKeyboardOverlap(root);
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const lastAsked = useRef(0);
  /** Until the person scrolls on their own. */
  const follow = useRef(true);
  const lastMine = messages.findLast((m) => m.role === 'user')?.id;
  const busy = messages.some((m) => m.status === 'thinking');

  const water = async (glasses: number): Promise<AskCard | null> => {
    if (!(await health.ensure())) return null;
    const day = dayKey(new Date());
    const now = await getSettings(db);
    if (!now.trackWater) await saveSettings(db, { trackWater: true });
    await setWater(db, day, (now.water[day] ?? 0) + glasses);
    return { kind: 'water', glasses, day };
  };

  /** Does what the answer says and returns the cards that show it. */
  const act = async (a: AssistantAnswer): Promise<{ cards: AskCard[]; declined: boolean }> => {
    const cards: AskCard[] = [];
    let declined = false;
    if (a.food) {
      if (await health.ensure()) {
        const total = foodTotals(a.food.items);
        const day = dayKey(addDays(new Date(), -a.food.daysAgo));
        const slot = a.food.slot ?? slotForTime(new Date());
        const mealId = await quickAdd(db, { day, slot, title: a.food.title, ...total, items: a.food.items });
        cards.push({ kind: 'food', mealId, title: a.food.title, kcal: total.kcal, day, slot });
      } else declined = true;
    }
    if (a.water > 0 && !declined) {
      const card = await water(a.water);
      if (card) cards.push(card);
      else declined = true;
    }
    if (a.groceries.length) {
      for (const g of a.groceries) await addManualItem(db, g);
      cards.push({ kind: 'groceries', items: a.groceries });
    }
    if (a.recipe) cards.push({ kind: 'recipe', draft: a.recipe });
    if (a.search) cards.push({ kind: 'search', q: a.search });
    if (a.planWeek) cards.push({ kind: 'plan' });
    if (a.showDay) cards.push({ kind: 'day' });
    return { cards, declined };
  };

  const ask = async (req: AskRequest) => {
    const q = req.text.trim();
    follow.current = true;
    const local = req.photo ? null : localIntent(q);
    if (local?.kind === 'link') return router.push({ pathname: '/import', params: { url: local.url } });
    if (local) {
      const card: AskCard | null = local.kind === 'water' ? await water(local.glasses) : { kind: 'plan' };
      if (!card) return setText(q);
      addMessage({ role: 'user', text: q });
      addMessage({
        role: 'assistant',
        text: local.kind === 'water' ? t('Added.') : t('Let’s fill your week.'),
        cards: [card],
      });
      return;
    }
    // Nothing goes to the AI before the person allows it; "Not now" keeps what they typed.
    const giveBack = () => {
      setText(q);
      setPhoto(req.photo);
    };
    if (!(await ai.ensure())) return giveBack();
    const history = historyFor(messages);
    const mine = addMessage({ role: 'user', text: q, photoUri: req.photo?.uri });
    const reply = addMessage({ role: 'assistant', text: '', status: 'thinking' });
    try {
      const now = await getSettings(db);
      const res = await askAssistant({
        text: q,
        images: req.photo ? [await toUploadJpeg(req.photo, 1024)] : [],
        history,
        diets: now.diets,
        allergies: now.allergies,
        household: now.household,
      });
      if (res.ok) {
        const { cards, declined } = await act(res.answer);
        updateMessage(reply, {
          status: undefined,
          text: declined ? t('Not logged: calorie and water tracking is off.') : t(res.answer.reply),
          cards,
        });
      } else if (res.error === 'limit') {
        removeMessages([mine, reply]);
        giveBack();
        setLimit({ limit: res.limit ?? 10, resetsAt: res.resetsAt ?? new Date().toISOString() });
      } else {
        removeMessages([mine]);
        giveBack();
        updateMessage(reply, {
          status: 'failed',
          text:
            res.error === 'offline'
              ? t('You’re offline. Send it again when you’re back.')
              : res.error === 'busy'
                ? t('That’s a lot for one day. Try again tomorrow.')
                : t('That didn’t work. Send it again in a moment.'),
        });
      }
    } catch {
      removeMessages([mine]);
      giveBack();
      updateMessage(reply, { status: 'failed', text: t('That didn’t work. Send it again in a moment.') });
    }
  };

  // What was typed on the tab. After the settings are here: the consent questions read them.
  const ready = !!settings;
  useEffect(() => {
    if (!ready) return;
    const r = takeOver();
    if (r) void ask(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const canSend = (!!text.trim() || !!photo) && !busy;
  // Return sends the text the field itself holds: typed fast, state can still be a few letters behind.
  const send = (typed = text) => {
    if (busy || (!typed.trim() && !photo)) return;
    const req = { text: typed, photo };
    setText('');
    setPhoto(null);
    removeMessages(messages.filter((m) => m.status === 'failed').map((m) => m.id));
    void ask(req);
  };
  const addPhoto = () =>
    Alert.alert(t('Add a photo'), t('Your plate to count it, or a recipe to save it.'), [
      { text: t('Take photo'), onPress: () => takePhoto().then((p) => p && setPhoto(p)) },
      { text: t('Choose from library'), onPress: () => pickPhoto().then((p) => p && setPhoto(p)) },
      { text: t('Cancel'), style: 'cancel' },
    ]);

  return (
    <View ref={root} style={styles.screen}>
      <ModalBar
        heading={
          <Display fit size={26}>
            {rich(t('Ask *anything*'), (s) => (
              <Italic>{s}</Italic>
            ))}
          </Display>
        }
        right={[
          cross(),
          ...(messages.length > 0 && !busy
            ? [{ label: t('New chat'), symbol: 'square.and.pencil' as const, onPress: clearMessages }]
            : []),
        ]}
      />
      <ModalScroll
        ref={list}
        under={dock}
        keyboardDismissMode="interactive"
        // The last question at the top, so a long answer is read from its beginning.
        onContentSizeChange={() => {
          if (follow.current && lastMine)
            list.current?.scrollTo({ y: Math.max(SCROLL_TOP, lastAsked.current - 8 + SCROLL_TOP), animated: true });
        }}
        onScrollBeginDrag={() => {
          follow.current = false;
        }}
      >
        {messages.length === 0 && (
          <View style={{ gap: 10 }}>
            <Text style={[type.body, { color: color.muted, lineHeight: 22 }]}>
              {t('Log food and water, find or create a recipe, plan the week, add groceries.')}
            </Text>
            {EXAMPLES.map((e) => (
              <Pressable
                key={e}
                accessibilityRole="button"
                onPress={() => void ask({ text: e, photo: null })}
                style={styles.example}
              >
                <Text style={type.body}>{e}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {messages.map((m) => (
          <View
            key={m.id}
            onLayout={
              m.id === lastMine
                ? (e) => {
                    lastAsked.current = e.nativeEvent.layout.y;
                  }
                : undefined
            }
          >
            <Message m={m} />
          </View>
        ))}
      </ModalScroll>
      <ModalDock keyboard={keyboard} onHeight={setDock}>
        {photo && (
          <View style={{ alignSelf: 'flex-start' }}>
            <Image source={{ uri: photo.uri }} style={styles.photo} contentFit="cover" />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Remove the photo')}
              hitSlop={10}
              onPress={() => setPhoto(null)}
              style={styles.photoRemove}
            >
              <Close size={10} color={color.onInk} />
            </Pressable>
          </View>
        )}
        <Glass style={styles.glass}>
          <View style={styles.field}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Add a photo')}
              onPress={addPhoto}
              style={styles.lead}
            >
              <Camera size={21} />
            </Pressable>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={messages.length ? t('Anything else?') : t('Ask anything')}
              placeholderTextColor={color.muted}
              accessibilityLabel={t('Ask anything')}
              multiline
              submitBehavior="submit"
              onSubmitEditing={(e) => send(e.nativeEvent.text)}
              returnKeyType="send"
              maxLength={2000}
              style={styles.input}
            />
            {(canSend || busy) && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('Send')}
                disabled={!canSend}
                onPress={() => send()}
                style={[styles.send, busy && { backgroundColor: color.tonal }]}
              >
                <ArrowUp size={18} color={busy ? color.onTonal : color.onInk} />
              </Pressable>
            )}
          </View>
        </Glass>
      </ModalDock>
      {ai.sheet}
      {health.sheet}
      {limit && <LimitSheet visible onClose={() => setLimit(null)} limit={limit.limit} resetsAt={limit.resetsAt} />}
    </View>
  );
}

function Message({ m }: { m: AskMessage }) {
  if (m.role === 'user')
    return (
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        {m.photoUri && <Image source={{ uri: m.photoUri }} style={styles.sentPhoto} contentFit="cover" />}
        {!!m.text && (
          <View style={styles.mine}>
            <Text style={[type.body, { fontSize: 16, lineHeight: 22 }]}>{m.text}</Text>
          </View>
        )}
      </View>
    );
  if (m.status === 'thinking')
    return (
      <View accessibilityLabel={t('Thinking')} style={{ alignItems: 'flex-start' }}>
        <ActivityIndicator color={color.muted} />
      </View>
    );
  return (
    <View accessibilityLiveRegion="polite" style={{ gap: 12 }}>
      {!!m.text && <Text style={[type.body, { fontSize: 16, lineHeight: 23 }]}>{m.text}</Text>}
      {m.cards?.map((c, i) => (
        <Card key={i} card={c} onChange={(patch) => updateCard(m.id, i, patch)} />
      ))}
    </View>
  );
}

function Card({ card: c, onChange }: { card: AskCard; onChange: (patch: Partial<AskCard>) => void }) {
  const db = useSQLiteContext();
  switch (c.kind) {
    case 'food':
      return (
        <Done
          eyebrow={`${t(SLOT_LABEL[c.slot])} · ${c.day === dayKey(new Date()) ? t('Today') : capital(weekdayDate(parseDay(c.day)))}`}
          title={c.title}
          note={c.undone ? t('Taken off your log') : t('{n} kcal, estimated', { n: num(c.kcal) })}
          undone={c.undone}
          onUndo={async () => {
            await removeMeal(db, c.mealId);
            onChange({ undone: true });
          }}
          onEdit={() => router.push({ pathname: '/meals/quick', params: { id: c.mealId } })}
        />
      );
    case 'water':
      return (
        <Done
          eyebrow={t('Water')}
          title={tn(c.glasses, '{n} glass', '{n} glasses')}
          note={c.undone ? t('Taken off your log') : t('{n} ml', { n: c.glasses * 250 })}
          undone={c.undone}
          onUndo={async () => {
            const { water } = await getSettings(db);
            await setWater(db, c.day, Math.max(0, (water[c.day] ?? 0) - c.glasses));
            onChange({ undone: true });
          }}
        />
      );
    case 'groceries':
      return (
        <View style={styles.card}>
          <Eyebrow>{t('On your grocery list')}</Eyebrow>
          {c.items.map((g, i) => (
            <Line key={i} style={type.body}>
              {g}
            </Line>
          ))}
          <SecondaryButton label={t('Open the list')} onPress={() => leaveTo('/groceries')} style={styles.cardBtn} />
        </View>
      );
    case 'recipe':
      return <RecipeCard card={c} onSaved={(savedId) => onChange({ savedId })} />;
    case 'search':
      return <SearchCard q={c.q} />;
    case 'plan':
      return (
        <PrimaryButton label={t('Plan my week')} onPress={() => router.push('/meals/plan')} style={{ height: 50 }} />
      );
    case 'day':
      return <DayCard />;
  }
}

/** "Tue Nov 3", in the order the language has it. */
const weekdayDate = (d: Date) =>
  t('{weekday} {date}', {
    weekday: date(d, { weekday: 'short' }),
    date: date(d, { month: 'short', day: 'numeric' }),
  });

/** Closes the chat, then shows a tab. */
function leaveTo(tab: '/groceries' | '/meals') {
  router.back();
  router.navigate(tab);
}

function Done({
  eyebrow,
  title,
  note,
  undone,
  onUndo,
  onEdit,
}: {
  eyebrow: string;
  title: string;
  note: string;
  undone?: boolean;
  onUndo: () => void;
  onEdit?: () => void;
}) {
  return (
    <View style={[styles.card, { flexDirection: 'row', alignItems: 'center', gap: 14 }]}>
      <View style={{ flex: 1, gap: 3, opacity: undone ? 0.5 : 1 }}>
        <Eyebrow>{eyebrow}</Eyebrow>
        <Line style={styles.cardTitle}>{title}</Line>
        <Line style={type.small}>{note}</Line>
      </View>
      {!undone && onEdit && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Edit {title}', { title })}
          hitSlop={8}
          onPress={onEdit}
        >
          <Line style={type.link}>{t('Edit')}</Line>
        </Pressable>
      )}
      {!undone && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Undo {title}', { title })}
          hitSlop={8}
          onPress={onUndo}
        >
          <Line style={type.link}>{t('Undo')}</Line>
        </Pressable>
      )}
    </View>
  );
}

function RecipeCard({
  card: { draft: r, savedId },
  onSaved,
}: {
  card: Extract<AskCard, { kind: 'recipe' }>;
  onSaved: (id: string) => void;
}) {
  const db = useSQLiteContext();
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      onSaved(await insertRecipe(db, r));
    } catch {
      Alert.alert(t('Couldn’t save the recipe'), t('Please try again.'));
    } finally {
      setSaving(false);
    }
  };
  const meta = [
    r.totalMinutes ? t('{n} min', { n: r.totalMinutes }) : null,
    t('Serves {n}', { n: r.servings }),
    r.nutrition ? t('≈ {n} kcal a serving', { n: num(r.nutrition.kcal) }) : null,
  ];
  return (
    <View style={styles.card}>
      <Eyebrow>
        {/* The server's own label here, never a person's name. */}
        {r.source.author ? t(r.source.author) : t('Written by AI')}
      </Eyebrow>
      <Display size={24}>{r.title}</Display>
      <Line style={type.small}>{meta.filter(Boolean).join(' · ')}</Line>
      <View style={{ gap: 5, paddingTop: 6 }}>
        {r.ingredients.map((i, k) => (
          <Text key={k} style={type.body}>
            {[ingredientAmount(i, r.servings, r.servings), i.name].filter(Boolean).join(' ')}
          </Text>
        ))}
      </View>
      <View style={{ gap: 8, paddingTop: 8 }}>
        {r.steps.map((s, k) => (
          <Text key={k} style={[type.body, { lineHeight: 22 }]}>
            <Text style={{ fontFamily: font.semibold }}>{k + 1}. </Text>
            {s.text}
          </Text>
        ))}
      </View>
      {savedId ? (
        <SecondaryButton
          label={t('Saved. Open it')}
          onPress={() => router.replace(`/recipe/${savedId}`)}
          style={styles.cardBtn}
        />
      ) : (
        <PrimaryButton
          label={t('Save to Library')}
          disabled={saving}
          onPress={save}
          style={[styles.cardBtn, { height: 50 }]}
        />
      )}
    </View>
  );
}

/** Their own recipes first, then Discover's. */
function SearchCard({ q }: { q: string }) {
  const recipes = useDbQuery(listRecipes, []);
  const collections = useDbQuery(listCollections, []);
  const remote = useRemote(() => fetchList({ q, limit: 8 }), [q]);
  const own = recipes && collections ? searchText(recipes, collections, q).slice(0, 3) : [];
  const saved = new Set(recipes?.flatMap((r) => [r.rcpId, r.source.url]));
  const others = (remote.data?.items ?? []).filter((c) => !saved.has(c.id) && !saved.has(c.sourceUrl)).slice(0, 5);
  if (!own.length && !others.length)
    return (
      <Text style={type.small}>
        {remote.loading ? t('Looking…') : (remote.error ?? t('Nothing found for “{q}”. Ask me to create one.', { q }))}
      </Text>
    );
  return (
    <View style={[styles.card, { paddingVertical: 8 }]}>
      {own.map((r) => (
        <Found
          key={r.id}
          art={<RecipeArt imageUri={r.imageUri} tone={r.tone} style={styles.thumb} />}
          source={t('In your library')}
          title={r.title}
          onPress={() => router.replace(`/recipe/${r.id}`)}
        />
      ))}
      {others.map((c) => (
        <Found
          key={c.id}
          art={<DiscoverArt card={c} style={styles.thumb} />}
          source={c.creator ?? t('Discover')}
          title={c.title}
          onPress={() => router.replace(`/discover/${c.id}`)}
        />
      ))}
      <Pressable
        accessibilityRole="button"
        hitSlop={6}
        onPress={() => router.replace({ pathname: '/discover/search', params: { q } })}
        style={{ paddingVertical: 10 }}
      >
        <Line style={type.link}>{t('See all in Discover')}</Line>
      </Pressable>
    </View>
  );
}

function Found({
  art,
  source,
  title,
  onPress,
}: {
  art: ReactNode;
  source: string;
  title: string;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.found}>
      {art}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={type.source} numberOfLines={1}>
          {source}
        </Text>
        <Text style={styles.foundTitle} numberOfLines={2}>
          {title}
        </Text>
      </View>
      <ChevronRight size={14} color={color.borderStrong} />
    </Pressable>
  );
}

function DayCard() {
  const day = dayKey(new Date());
  const meals = useDbQuery((d) => listMeals(d, day, day), [day]);
  const settings = useDbQuery(getSettings, []);
  if (!meals || !settings) return null;
  const eaten = meals.filter((m) => m.logged).reduce((s, m) => s + (m.kcal ?? 0), 0);
  const left = settings.kcalGoal - eaten;
  return (
    <View style={styles.card}>
      <Eyebrow>{t('Today')}</Eyebrow>
      <Line style={styles.cardTitle}>
        {settings.tracking
          ? left >= 0
            ? t('{n} kcal left', { n: num(left) })
            : t('{n} kcal over', { n: num(-left) })
          : t('{n} kcal eaten', { n: num(eaten) })}
      </Line>
      <Text style={type.small}>
        {settings.tracking
          ? `${t('{eaten} eaten of {goal}', { eaten: num(eaten), goal: num(settings.kcalGoal) })} · `
          : ''}
        {tn(settings.waterGoal, '{drunk} of {n} glass of water', '{drunk} of {n} glasses of water', {
          drunk: settings.water[day] ?? 0,
        })}
      </Text>
      <SecondaryButton label={t('Open Meals')} onPress={() => leaveTo('/meals')} style={styles.cardBtn} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  example: {
    minHeight: 48,
    borderRadius: 24,
    paddingHorizontal: 18,
    justifyContent: 'center',
    backgroundColor: color.surface,
  },
  mine: {
    maxWidth: '85%',
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderBottomRightRadius: 6,
    backgroundColor: color.tonal,
  },
  sentPhoto: { width: 150, height: 150, borderRadius: 20 },
  card: { padding: 16, borderRadius: 22, backgroundColor: color.surface, gap: 5 },
  cardTitle: { fontFamily: font.display, fontSize: 20, lineHeight: 25, color: color.ink },
  cardBtn: { height: 46, marginTop: 10 },
  thumb: { width: 48, height: 48, borderRadius: 24, overflow: 'hidden' },
  found: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64 },
  foundTitle: { fontFamily: font.display, fontSize: 16, lineHeight: 20, color: color.ink },
  glass: { borderRadius: 26 },
  field: { minHeight: 52, flexDirection: 'row', alignItems: 'flex-end', paddingRight: 6 },
  lead: { width: 46, height: 52, paddingLeft: 6, alignItems: 'center', justifyContent: 'center' },
  input: {
    flex: 1,
    maxHeight: 130,
    paddingTop: 15,
    paddingBottom: 15,
    paddingRight: 8,
    fontFamily: font.body,
    fontSize: 16,
    color: color.ink,
  },
  send: {
    width: 40,
    height: 40,
    marginBottom: 6,
    borderRadius: 20,
    backgroundColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photo: { width: 64, height: 64, borderRadius: 16 },
  photoRemove: {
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
});
