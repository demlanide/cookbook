import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { color, font } from '@/theme';

const LABELS: Record<string, string> = {
  index: 'Library',
  discover: 'Discover',
  meals: 'Meals',
  groceries: 'Groceries',
};

/** Floating pill nav from the design: four equal segments, the current one filled black. */
export function TabBar({ state, navigateToTab, insets }: BottomTabBarProps) {
  return (
    <View accessibilityRole="tablist" style={[styles.bar, { bottom: Math.max(insets.bottom - 6, 12) }]}>
      {state.routes.map((route, i) => {
        const focused = state.index === i;
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            onPress={() => !focused && navigateToTab(route.key)}
            style={[styles.tab, focused && styles.tabOn]}
          >
            <Text style={[styles.label, focused && styles.labelOn]}>{LABELS[route.name] ?? route.name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Space to leave under scroll content so the last row clears the floating bar. */
export const TAB_BAR_CLEARANCE = 120;

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 20,
    right: 20,
    height: 60,
    padding: 6,
    gap: 4,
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
  tabOn: { backgroundColor: color.ink },
  label: { fontFamily: font.medium, fontSize: 12, letterSpacing: 0.5, color: color.muted },
  labelOn: { fontFamily: font.semibold, color: color.onInk },
});
