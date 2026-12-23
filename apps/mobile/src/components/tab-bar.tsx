import { Image } from 'expo-image';
import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Alert, Animated, Easing, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { dayKey } from '@dinnershelf/shared';

import { Glass } from '@/components/glass';
import { useHealthConsent } from '@/components/health-consent';
import {
  ArrowUp,
  Basket,
  Books,
  Camera,
  ChevronRight,
  Compass,
  Drop,
  ForkKnife,
  Link,
  Plus,
  Search,
} from '@/components/icons';
import { QuickLog } from '@/components/quick-log';
import { addManualItem } from '@/db/groceries';
import { listCollections, listRecipes } from '@/db/repo';
import { getSettings, saveSettings, setWater } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { handOver, localIntent, useAskMessages } from '@/lib/ask';
import { searchText } from '@/lib/library-search';
import { pickPhoto, takePhoto, type PickedImage } from '@/lib/photos';
import { useKeyboardOverlap } from '@/lib/use-keyboard';
import { color, font, type } from '@/theme';

/** The + with its quick-log menu, put away while the field does its jobs. */
const SHOW_QUICK_LOG = false;

const TABS: Record<string, { label: string; icon: SFSymbol; on: SFSymbol; fallback: (c: string) => ReactNode }> = {
  index: {
    label: 'Library',
    icon: 'books.vertical',
    on: 'books.vertical.fill',
    fallback: (c) => <Books size={24} color={c} />,
  },
  discover: { label: 'Discover', icon: 'safari', on: 'safari.fill', fallback: (c) => <Compass size={24} color={c} /> },
  meals: {
    label: 'Meals',
    icon: 'fork.knife',
    on: 'fork.knife',
    fallback: (c) => <ForkKnife size={24} color={c} />,
  },
  groceries: { label: 'Groceries', icon: 'basket', on: 'basket.fill', fallback: (c) => <Basket size={24} color={c} /> },
};

const FIELD = 52;
const BAR = 58;
const PAD = 5;
const GAP = 10;
/** Close to the iOS keyboard's own curve, so the field and the keyboard move as one. */
const KEYBOARD_EASE = Easing.bezier(0.2, 0.9, 0.3, 1);
/** How long a glass just added can be taken back. */
const UNDO_MS = 5_000;

/**
 * The bottom of every tab, on Liquid Glass: icon tabs, and above them the one field that tab is
 * about. Library and Meals ask anything, Discover searches, Groceries adds to the list. While
 * typing, the field rides up on the keyboard.
 */
export function TabBar({ state, navigateToTab, insets }: BottomTabBarProps) {
  const db = useSQLiteContext();
  const bottom = Math.max(insets.bottom - 8, 12);
  const route = state.routes[state.index].name;
  const asks = route === 'index' || route === 'meals';

  const [text, setText] = useState('');
  const [item, setItem] = useState('');
  const [typing, setTyping] = useState(false);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const root = useRef<ComponentRef<typeof View>>(null);

  // Only for its own field: a sheet's keyboard over the tabs doesn't move it.
  const overlap = useKeyboardOverlap(root);
  const lift = typing && overlap > 0 ? Math.max(0, overlap + 8 - (bottom + BAR + GAP)) : 0;
  const rise = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(rise, { toValue: -lift, duration: 280, easing: KEYBOARD_EASE, useNativeDriver: true }).start();
  }, [rise, lift]);

  const settings = useDbQuery(getSettings, []);
  const health = useHealthConsent(settings);
  const today = dayKey(new Date());
  const glasses = settings?.water[today] ?? 0;
  const goal = settings?.waterGoal ?? 8;

  // Water goes in right here, and can be taken back for a few seconds.
  const [undo, setUndo] = useState<{ day: string; glasses: number } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (undoTimer.current) clearTimeout(undoTimer.current);
    },
    [],
  );
  const addWater = async (n: number) => {
    if (!(await health.ensure())) return;
    const now = await getSettings(db);
    // Counted water that shows nowhere would look lost.
    if (!now.trackWater) await saveSettings(db, { trackWater: true });
    await setWater(db, today, (now.water[today] ?? 0) + n);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo({ day: today, glasses: n });
    undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS);
  };
  const undoWater = async () => {
    if (!undo) return;
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo(null);
    const { water } = await getSettings(db);
    await setWater(db, undo.day, Math.max(0, (water[undo.day] ?? 0) - undo.glasses));
  };

  const done = () => {
    setText('');
    Keyboard.dismiss();
  };
  const ask = (q: string, photo: PickedImage | null = null) => {
    handOver({ text: q, photo });
    done();
    router.push('/ask');
  };
  // Return sends the text the field itself holds: typed fast, state can still be a few letters behind.
  const send = (typed = text) => {
    const q = typed.trim();
    if (!q) return;
    const local = localIntent(q);
    if (local?.kind === 'water') {
      done();
      void addWater(local.glasses);
    } else if (local?.kind === 'link') {
      done();
      router.push({ pathname: '/import', params: { url: local.url } });
    } else if (local?.kind === 'plan') {
      done();
      router.push('/meals/plan');
    } else ask(q);
  };
  const addPhoto = () => {
    const use = (p: PickedImage | null) => p && ask(text.trim(), p);
    Alert.alert('Add a photo', 'Your plate to count it, or a recipe to save it.', [
      { text: 'Take photo', onPress: () => takePhoto().then(use) },
      { text: 'Choose from library', onPress: () => pickPhoto().then(use) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };
  const addItem = async (typed = item) => {
    const name = typed.trim();
    if (!name) return field.current?.focus();
    setItem('');
    await addManualItem(db, name);
  };

  // The light pill slides to the chosen tab.
  const count = state.routes.length;
  const [inner, setInner] = useState(0);
  const tabW = inner > 0 ? inner / count : 0;
  const pos = useRef(new Animated.Value(state.index)).current;
  useEffect(() => {
    Animated.spring(pos, {
      toValue: state.index,
      useNativeDriver: true,
      damping: 18,
      stiffness: 220,
      mass: 0.8,
    }).start();
  }, [pos, state.index]);

  const fieldBottom = bottom + BAR + GAP;
  return (
    <View ref={root} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {/* The page fades out under the glass instead of being cut by it. */}
      <View pointerEvents="none" style={[styles.fade, { height: fieldBottom + FIELD + 36 }]}>
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={color.bg} stopOpacity="0" />
              <Stop offset="0.5" stopColor={color.bg} stopOpacity="0.65" />
              <Stop offset="1" stopColor={color.bg} stopOpacity="0.95" />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#fade)" />
        </Svg>
      </View>

      <View style={[styles.barWrap, { bottom }]}>
        <Glass style={styles.bar}>
          <View accessibilityRole="tablist" style={styles.tabs} onLayout={(e) => setInner(e.nativeEvent.layout.width)}>
            {tabW > 0 && (
              <Animated.View
                pointerEvents="none"
                style={[styles.pill, { width: tabW, transform: [{ translateX: Animated.multiply(pos, tabW) }] }]}
              />
            )}
            {state.routes.map((r, i) => {
              const on = state.index === i;
              const tab = TABS[r.name];
              const tint = on ? color.ink : color.muted;
              return (
                <Pressable
                  key={r.key}
                  accessibilityRole="tab"
                  accessibilityLabel={tab.label}
                  accessibilityState={{ selected: on }}
                  onPress={() => !on && navigateToTab(r.key)}
                  style={styles.tab}
                >
                  <SymbolView
                    name={{ ios: on ? tab.on : tab.icon }}
                    size={25}
                    weight={on ? 'semibold' : 'regular'}
                    tintColor={tint}
                    fallback={tab.fallback(tint)}
                  />
                </Pressable>
              );
            })}
          </View>
        </Glass>
      </View>

      {typing && asks && (
        <Pressable
          accessibilityLabel="Close"
          style={[StyleSheet.absoluteFill, styles.veil]}
          onPress={Keyboard.dismiss}
        />
      )}

      <Animated.View
        pointerEvents="box-none"
        style={[styles.dock, { bottom: fieldBottom, transform: [{ translateY: rise }] }]}
      >
        {undo && !typing && (
          <Glass style={styles.toast}>
            <Drop size={18} />
            <Text accessibilityRole="alert" style={styles.toastText} numberOfLines={1}>
              {undo.glasses === 1 ? 'Glass added' : `${undo.glasses} glasses added`} · {glasses} of {goal}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Undo the water"
              hitSlop={8}
              onPress={undoWater}
              style={styles.toastUndo}
            >
              <Text style={styles.toastUndoText}>Undo</Text>
            </Pressable>
          </Glass>
        )}
        {typing && asks && (
          <AskPanel
            text={text.trim()}
            glasses={glasses}
            goal={goal}
            onClose={done}
            onWater={() => {
              done();
              void addWater(1);
            }}
            onPhoto={addPhoto}
          />
        )}
        {route === 'discover' ? (
          <Glass style={styles.fieldGlass}>
            <Pressable
              accessibilityRole="search"
              accessibilityLabel="Search Discover"
              onPress={() => router.push('/discover/search')}
              style={[styles.field, { paddingLeft: 18 }]}
            >
              <Search size={18} />
              <Text style={[type.body, { color: color.muted, flex: 1 }]}>Recipes, ingredients, creators</Text>
            </Pressable>
          </Glass>
        ) : (
          <Glass style={styles.fieldGlass}>
            <View style={styles.field}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={asks ? 'Add a photo' : 'Add an item'}
                onPress={() => void (asks ? addPhoto() : addItem())}
                style={styles.lead}
              >
                {asks ? <Camera size={21} /> : <Plus size={18} />}
              </Pressable>
              <TextInput
                key={asks ? 'ask' : 'item'}
                ref={field}
                value={asks ? text : item}
                onChangeText={asks ? setText : setItem}
                onFocus={() => setTyping(true)}
                onBlur={() => setTyping(false)}
                onSubmitEditing={(e) => void (asks ? send : addItem)(e.nativeEvent.text)}
                submitBehavior="submit"
                placeholder={asks ? 'Ask anything' : 'Add an item'}
                placeholderTextColor={color.muted}
                accessibilityLabel={
                  asks ? 'Ask anything: find a recipe, log food or water, plan the week' : 'Add an item'
                }
                returnKeyType={asks ? 'send' : 'done'}
                maxLength={asks ? 2000 : 120}
                style={styles.input}
              />
              {!!(asks ? text : item).trim() && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={asks ? 'Send' : 'Add'}
                  onPress={() => void (asks ? send() : addItem())}
                  style={styles.send}
                >
                  <ArrowUp size={18} color={color.onInk} />
                </Pressable>
              )}
            </View>
          </Glass>
        )}
      </Animated.View>

      {SHOW_QUICK_LOG && (
        <QuickLog bottom={fieldBottom + FIELD + 12} glasses={glasses} goal={goal} onWater={() => addWater(1)} />
      )}
      {health.sheet}
    </View>
  );
}

/**
 * Over the field while it's in use: what can be done at once, and the person's own recipes as
 * they type. None of it uses AI.
 */
function AskPanel({
  text,
  glasses,
  goal,
  onClose,
  onWater,
  onPhoto,
}: {
  text: string;
  glasses: number;
  goal: number;
  onClose: () => void;
  onWater: () => void;
  onPhoto: () => void;
}) {
  const recipes = useDbQuery(listRecipes, []);
  const collections = useDbQuery(listCollections, []);
  const chatting = useAskMessages().length > 0;
  const go = (open: () => void) => () => {
    onClose();
    open();
  };
  const found = text.length > 1 && recipes && collections ? searchText(recipes, collections, text).slice(0, 3) : [];
  return (
    <View style={styles.panel}>
      {text ? (
        <>
          {found.map((r) => (
            <Row
              key={r.id}
              icon={
                r.imageUri ? (
                  <Image source={{ uri: r.imageUri }} style={styles.thumb} contentFit="cover" />
                ) : (
                  <View style={[styles.thumb, { backgroundColor: r.tone }]} />
                )
              }
              title={r.title}
              note="In your library"
              onPress={go(() => router.push(`/recipe/${r.id}`))}
            />
          ))}
          <Row
            icon={<Search size={18} />}
            title={`Search Discover for “${text}”`}
            onPress={go(() => router.push({ pathname: '/discover/search', params: { q: text } }))}
          />
        </>
      ) : (
        <>
          {chatting && (
            <Row icon={<ArrowUp size={18} />} title="Back to your chat" onPress={go(() => router.push('/ask'))} />
          )}
          <Row
            icon={<Drop size={20} />}
            title="A glass of water"
            note={`${glasses} of ${goal} today`}
            onPress={onWater}
          />
          <Row icon={<Camera size={20} />} title="Snap a meal" note="Counted from a photo" onPress={onPhoto} />
          <Row
            icon={<ForkKnife size={20} />}
            title="Plan my week"
            note="Recipes for you, groceries too"
            onPress={go(() => router.push('/meals/plan'))}
          />
          <Row
            icon={<Link size={20} />}
            title="Save a recipe"
            note="A link, screenshots or your own"
            onPress={go(() => router.push('/import'))}
          />
        </>
      )}
    </View>
  );
}

function Row({ icon, title, note, onPress }: { icon: ReactNode; title: string; note?: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.surface }]}
    >
      <View style={styles.rowIcon}>{icon}</View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={type.bodyMedium} numberOfLines={1}>
          {title}
        </Text>
        {!!note && <Text style={type.small}>{note}</Text>}
      </View>
      <ChevronRight size={14} color={color.borderStrong} />
    </Pressable>
  );
}

/** Space to leave under scroll content so the last row clears the field and the tabs. */
export const TAB_BAR_CLEARANCE = 180;

const styles = StyleSheet.create({
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  barWrap: { position: 'absolute', left: 16, right: 16 },
  bar: { height: BAR, borderRadius: BAR / 2, padding: PAD },
  tabs: { flex: 1, flexDirection: 'row' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: BAR / 2 - PAD,
    backgroundColor: 'rgba(17,17,17,0.08)',
  },
  veil: { backgroundColor: 'rgba(255,255,255,0.6)' },
  dock: { position: 'absolute', left: 16, right: 16, gap: 10 },
  fieldGlass: { height: FIELD, borderRadius: FIELD / 2 },
  field: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 6 },
  lead: { width: 46, height: FIELD, paddingLeft: 6, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, height: FIELD, marginLeft: -8, fontFamily: font.body, fontSize: 16, color: color.ink },
  send: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toast: {
    height: FIELD,
    borderRadius: FIELD / 2,
    paddingLeft: 18,
    paddingRight: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  toastText: { flex: 1, fontFamily: font.medium, fontSize: 15, color: color.ink },
  toastUndo: {
    height: 40,
    paddingHorizontal: 18,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.tonal,
  },
  toastUndoText: { fontFamily: font.medium, fontSize: 14, color: color.onTonal },
  panel: {
    borderRadius: 26,
    paddingVertical: 6,
    overflow: 'hidden',
    backgroundColor: color.bg,
    borderWidth: 1,
    borderColor: color.borderSoft,
  },
  row: { minHeight: 56, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  thumb: { width: 36, height: 36, borderRadius: 18 },
});
