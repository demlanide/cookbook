import { router, type Href } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import { Camera, Link, Pencil, Plus } from '@/components/icons';
import { Display, Italic, Sheet } from '@/components/ui';
import { color, font, type } from '@/theme';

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

/**
 * Floating pill nav from the design: four equal segments, the current one filled black. Floating
 * above its right end, "+" holds the app's two main jobs (log what you ate, save a recipe), reachable from every tab
 * the moment the app opens, with nothing to load first.
 */
export function TabBar({ state, navigateToTab, insets }: BottomTabBarProps) {
  const bottom = Math.max(insets.bottom - 6, 12);
  const [open, setOpen] = useState(false);
  // Screens open once the sheet has gone: iOS can't present a modal over a closing one.
  const next = useRef<Href | null>(null);
  const go = (href: Href) => {
    next.current = href;
    setOpen(false);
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
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add: log food or save a recipe"
        onPress={() => setOpen(true)}
        style={[styles.add, { bottom: bottom + BAR + 12 }]}
      >
        <Plus size={22} color={color.onInk} />
      </Pressable>

      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        afterClose={() => {
          const href = next.current;
          next.current = null;
          if (href) router.push(href);
        }}
        label="Add"
      >
        <Display size={26}>
          What are you <Italic>adding?</Italic>
        </Display>
        <View>
          <Action
            icon={<Pencil size={18} />}
            title="Log what you ate"
            note="Describe it and we count the calories"
            onPress={() => go('/meals/quick')}
          />
          <Action
            icon={<Camera size={18} />}
            title="Snap a meal"
            note="A photo of your plate, counted for you"
            onPress={() => go({ pathname: '/meals/quick', params: { photo: '1' } })}
          />
          <Action
            icon={<Link size={18} />}
            title="Save a recipe"
            note="A link, screenshots or your own"
            onPress={() => go('/import')}
          />
        </View>
      </Sheet>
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
        <Text style={type.bodyMedium}>{title}</Text>
        <Text style={type.small}>{note}</Text>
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
  add: {
    position: 'absolute',
    right: 20,
    width: ADD,
    height: ADD,
    borderRadius: ADD / 2,
    backgroundColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: color.ink,
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: color.borderSoft,
  },
  actionIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: color.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
