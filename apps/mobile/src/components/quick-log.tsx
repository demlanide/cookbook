import { router, type Href } from 'expo-router';
import { useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Camera, Drop, Link, Pencil, Plus } from '@/components/icons';
import { rich, t } from '@/i18n';
import { snapMeal } from '@/lib/quick-start';
import { color, font } from '@/theme';
import { Line } from './line';

const ADD = 56;
/** The open menu: title and four rows; the + that turned into × sits beside the last one. */
const MENU_H = 20 + 32 + 8 + 4 * 64 + 10;
/** How far the × rises when open, to sit level with the last row. */
const X_LIFT = 10 + 32 - ADD / 2;

/**
 * "+" floating above the bar, holding the app's quick jobs. Hidden for now (SHOW_QUICK_LOG in
 * tab-bar.tsx): the "Ask anything" field does all of them.
 */
export function QuickLog({
  bottom,
  glasses,
  goal,
  onWater,
}: {
  bottom: number;
  glasses: number;
  goal: number;
  onWater: () => Promise<void>;
}) {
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
  const [poured, setPoured] = useState(false);
  const addWater = async () => {
    if (poured) return;
    setPoured(true);
    await onWater();
    setTimeout(() => {
      closeMenu();
      setTimeout(() => setPoured(false), 300);
    }, 650);
  };
  const closeMenu = (then?: Href | (() => void)) => {
    setOpen(false);
    Animated.spring(morph, { toValue: 0, useNativeDriver: false, damping: 22, stiffness: 300, mass: 0.8 }).start(
      ({ finished }) => {
        if (!finished) return;
        setShown(false);
        if (typeof then === 'function') then();
        else if (then) router.push(then);
      },
    );
  };

  return (
    <>
      {shown && (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            styles.backdrop,
            { opacity: morph.interpolate({ inputRange: [0, 1], outputRange: [0, 0.28] }) },
          ]}
        >
          <Pressable accessibilityLabel={t('Close')} style={StyleSheet.absoluteFill} onPress={() => closeMenu()} />
        </Animated.View>
      )}
      <Animated.View
        style={[
          styles.morph,
          {
            bottom,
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
            <Line style={styles.menuTitle}>
              {rich(t('What are you *adding?*'), (s) => (
                <Line style={{ fontFamily: font.displayItalic }}>{s}</Line>
              ))}
            </Line>
            <Action
              icon={<Pencil size={18} color={color.onInk} />}
              title={t('Log what you ate')}
              note={t('Describe it and we count it')}
              onPress={() => closeMenu('/meals/quick')}
            />
            <Action
              icon={<Camera size={18} color={color.onInk} />}
              title={t('Snap a meal')}
              note={t('A photo of your plate, counted')}
              onPress={() => closeMenu(snapMeal)}
            />
            <Action
              icon={<Drop size={18} color={color.onInk} />}
              title={poured ? t('Glass added') : t('A glass of water')}
              note={[t('{n} of {goal} today', { n: glasses, goal }), poured ? '' : t('+ {n} ml', { n: 250 })]
                .filter(Boolean)
                .join(' · ')}
              onPress={addWater}
            />
            <Action
              icon={<Link size={18} color={color.onInk} />}
              title={t('Save a recipe')}
              note={t('A link, screenshots or your own')}
              onPress={() => closeMenu('/import')}
            />
          </Animated.View>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={open ? t('Close') : t('Add: log food or save a recipe')}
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
        <Line style={styles.actionTitle}>{title}</Line>
        <Line style={styles.actionNote}>{note}</Line>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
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
