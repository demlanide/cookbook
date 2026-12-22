import { router, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { dayKey } from '@dinnershelf/shared';

import { Camera, Drop, Link, Pencil, Plus } from '@/components/icons';
import { getSettings, setWater } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { color, font } from '@/theme';

const LABELS: Record<string, string> = {
  index: 'Library',
  discover: 'Discover',
  meals: 'Meals',
  groceries: 'Groceries',
};

const ADD = 56;
const BAR = 60;
const PAD = 6;
const GAP = 4;
/** The open menu: title and four rows; the + that turned into × sits beside the last one. */
const MENU_H = 20 + 32 + 8 + 4 * 64 + 10;
/** How far the × rises when open, to sit level with the last row. */
const X_LIFT = 10 + 32 - ADD / 2;
/** How long a glass just added can be taken back beside the +. */
const UNDO_MS = 5_000;

/**
 * Floating pill nav from the design: four equal segments, the current one filled black. Floating
 * above its right end, "+" holds the app's two main jobs (log what you ate, save a recipe), reachable from every tab
 * the moment the app opens, with nothing to load first.
 */
export function TabBar({ state, navigateToTab, insets }: BottomTabBarProps) {
  const bottom = Math.max(insets.bottom - 6, 12);
  const fabBottom = bottom + BAR + 12;
  const menuW = Math.min(useWindowDimensions().width - 40, 320);
  // "+" grows into the menu from its own corner and shrinks back into it. While it moves, a
  // backdrop catches taps; the chosen screen opens once it has folded away.
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  const morph = useRef(new Animated.Value(0)).current;
  const openMenu = () => {
    setOpen(true);
    setShown(true);
    Animated.spring(morph, { toValue: 1, useNativeDriver: false, damping: 20, stiffness: 240, mass: 0.9 }).start();
  };
  // A glass of water is logged right here: the row shows the new count, then the menu folds away.
  const db = useSQLiteContext();
  const settings = useDbQuery(getSettings, []);
  const today = dayKey(new Date());
  const glasses = settings?.water[today] ?? 0;
  const [poured, setPoured] = useState(false);
  const addWater = async () => {
    if (poured) return;
    setPoured(true);
    await setWater(db, today, glasses + 1);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndoDay(today);
    undoTimer.current = setTimeout(() => setUndoDay(null), 950 + UNDO_MS);
    setTimeout(() => {
      closeMenu();
      setTimeout(() => setPoured(false), 300);
    }, 650);
  };
  // Once the menu has folded, the glass can be taken back for a few seconds. Holds the day it went to.
  const [undoDay, setUndoDay] = useState<string | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (undoTimer.current) clearTimeout(undoTimer.current);
    },
    [],
  );
  const undoWater = async () => {
    if (!undoDay) return;
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndoDay(null);
    const { water } = await getSettings(db);
    await setWater(db, undoDay, Math.max(0, (water[undoDay] ?? 0) - 1));
  };
  const closeMenu = (then?: Href) => {
    setOpen(false);
    Animated.spring(morph, { toValue: 0, useNativeDriver: false, damping: 22, stiffness: 300, mass: 0.8 }).start(
      ({ finished }) => {
        if (!finished) return;
        setShown(false);
        if (then) router.push(then);
      },
    );
  };

  // The black pill slides to the chosen tab; labels fade between grey and white as it passes.
  const count = state.routes.length;
  const [inner, setInner] = useState(0);
  const tabW = inner > 0 ? (inner - GAP * (count - 1)) / count : 0;
  const pos = useRef(new Animated.Value(state.index)).current;
  useEffect(() => {
    Animated.spring(pos, {
      toValue: state.index,
      useNativeDriver: false,
      damping: 18,
      stiffness: 220,
      mass: 0.8,
    }).start();
  }, [pos, state.index]);

  return (
    <>
      <View
        accessibilityRole="tablist"
        style={[styles.bar, { bottom }]}
        onLayout={(e) => setInner(e.nativeEvent.layout.width - PAD * 2 - 2)}
      >
        {tabW > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.pill,
              {
                width: tabW,
                transform: [{ translateX: Animated.multiply(pos, tabW + GAP) }],
              },
            ]}
          />
        )}
        {state.routes.map((route, i) => {
          const focused = state.index === i;
          const near = { inputRange: [i - 1, i, i + 1], outputRange: [0, 1, 0], extrapolate: 'clamp' as const };
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              onPress={() => !focused && navigateToTab(route.key)}
              style={styles.tab}
            >
              <Animated.Text
                style={[
                  styles.label,
                  {
                    color: pos.interpolate({ ...near, outputRange: [color.muted, color.onInk, color.muted] }),
                    fontFamily: focused ? font.semibold : font.medium,
                  },
                ]}
              >
                {LABELS[route.name] ?? route.name}
              </Animated.Text>
            </Pressable>
          );
        })}
      </View>
      {undoDay && !shown && (
        <View accessibilityRole="alert" style={[styles.toast, { bottom: fabBottom }]}>
          <Drop size={18} color={color.ink} />
          <Text style={styles.toastText} numberOfLines={1}>
            Glass added
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Undo the glass of water"
            hitSlop={8}
            onPress={undoWater}
            style={styles.toastUndo}
          >
            <Text style={styles.toastUndoText}>Undo</Text>
          </Pressable>
        </View>
      )}
      {shown && (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            styles.backdrop,
            { opacity: morph.interpolate({ inputRange: [0, 1], outputRange: [0, 0.28] }) },
          ]}
        >
          <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={() => closeMenu()} />
        </Animated.View>
      )}
      <Animated.View
        style={[
          styles.morph,
          {
            bottom: fabBottom,
            width: morph.interpolate({ inputRange: [0, 1], outputRange: [ADD, menuW] }),
            height: morph.interpolate({ inputRange: [0, 1], outputRange: [ADD, MENU_H] }),
          },
        ]}
      >
        {shown && (
          // Laid out at full size from the corner, so the growing card uncovers it rather than squashing it.
          <Animated.View
            pointerEvents={open ? 'auto' : 'none'}
            style={[
              styles.menu,
              {
                width: menuW,
                height: MENU_H,
                opacity: morph.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, 0, 1] }),
              },
            ]}
          >
            <Text style={styles.menuTitle}>
              What are you <Text style={{ fontFamily: font.displayItalic }}>adding?</Text>
            </Text>
            <Action
              icon={<Pencil size={18} color={color.onInk} />}
              title="Log what you ate"
              note="Describe it and we count it"
              onPress={() => closeMenu('/meals/quick')}
            />
            <Action
              icon={<Camera size={18} color={color.onInk} />}
              title="Snap a meal"
              note="A photo of your plate, counted"
              onPress={() => closeMenu({ pathname: '/meals/quick', params: { photo: '1' } })}
            />
            <Action
              icon={<Drop size={18} color={color.onInk} />}
              title={poured ? 'Glass added' : 'A glass of water'}
              note={`${glasses} of ${settings?.waterGoal ?? 8} today${poured ? '' : ' · + 250 ml'}`}
              onPress={addWater}
            />
            <Action
              icon={<Link size={18} color={color.onInk} />}
              title="Save a recipe"
              note="A link, screenshots or your own"
              onPress={() => closeMenu('/import')}
            />
          </Animated.View>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={open ? 'Close' : 'Add: log food or save a recipe'}
          onPress={() => (open ? closeMenu() : openMenu())}
          style={styles.addBtn}
        >
          <Animated.View
            style={{
              transform: [{ translateY: morph.interpolate({ inputRange: [0, 1], outputRange: [0, -X_LIFT] }) }],
            }}
          >
            <Animated.View
              style={{
                transform: [{ rotate: morph.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '135deg'] }) }],
              }}
            >
              <Plus size={22} color={color.onInk} />
            </Animated.View>
          </Animated.View>
        </Pressable>
      </Animated.View>
    </>
  );
}

function Action({
  icon,
  title,
  note,
  onPress,
}: {
  icon: React.ReactNode;
  title: string;
  note: string;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityHint={note} onPress={onPress} style={styles.action}>
      <View style={styles.actionIcon}>{icon}</View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.actionTitle}>{title}</Text>
        <Text style={styles.actionNote}>{note}</Text>
      </View>
    </Pressable>
  );
}

/** Space to leave under scroll content so the last row clears the floating bar and the + above it. */
export const TAB_BAR_CLEARANCE = 190;

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 20,
    right: 20,
    height: BAR,
    padding: PAD,
    gap: GAP,
    borderRadius: 30,
    backgroundColor: color.bg,
    borderWidth: 1,
    borderColor: color.borderSoft,
    flexDirection: 'row',
    shadowColor: color.ink,
    shadowOpacity: 0.08,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  tab: { flex: 1, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  pill: {
    position: 'absolute',
    top: PAD,
    left: PAD,
    bottom: PAD,
    borderRadius: 24,
    backgroundColor: color.ink,
  },
  label: { fontSize: 12, letterSpacing: 0.5 },
  backdrop: { backgroundColor: color.ink },
  morph: {
    position: 'absolute',
    right: 20,
    borderRadius: ADD / 2,
    backgroundColor: color.ink,
    overflow: 'hidden',
    shadowColor: color.ink,
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  // Beside the +, same height.
  toast: {
    position: 'absolute',
    left: 20,
    right: 20 + ADD + 12,
    height: ADD,
    borderRadius: ADD / 2,
    paddingLeft: 18,
    paddingRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: color.bg,
    borderWidth: 1,
    borderColor: color.borderSoft,
    shadowColor: color.ink,
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  toastText: { flex: 1, fontFamily: font.medium, fontSize: 15, color: color.ink },
  toastUndo: {
    height: 40,
    paddingHorizontal: 18,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.ink,
  },
  toastUndoText: { fontFamily: font.medium, fontSize: 14, color: color.onInk },
  menu: { position: 'absolute', right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 20 },
  menuTitle: { fontFamily: font.display, fontSize: 24, lineHeight: 32, color: color.onInk, marginBottom: 8 },
  addBtn: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: ADD,
    height: ADD,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Room on the right for the × in the corner.
  action: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 64, paddingRight: ADD - 12 },
  actionIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionTitle: { fontFamily: font.medium, fontSize: 15, color: color.onInk },
  actionNote: { fontFamily: font.body, fontSize: 12, color: 'rgba(255,255,255,0.6)' },
});
