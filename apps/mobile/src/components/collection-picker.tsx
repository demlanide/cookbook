import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { CollectionWithCount } from '@/db/repo';
import { color, font, space, type } from '@/theme';

/** Row of collection circles from the design; pick any number. */
export function CollectionPicker({
  collections,
  picked,
  onToggle,
  label,
}: {
  collections: CollectionWithCount[];
  picked: Set<string>;
  onToggle: (id: string) => void;
  label: string;
}) {
  if (collections.length === 0) return null;
  return (
    <View style={{ gap: 10 }}>
      <Text style={type.eyebrow}>
        {label} <Text style={styles.pickAny}>· pick any</Text>
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -space.gutter }}
        contentContainerStyle={{ paddingHorizontal: space.gutter, gap: 14, paddingVertical: 4 }}
        accessibilityLabel="Collections, pick any"
      >
        {collections.map((c) => {
          const on = picked.has(c.id);
          return (
            <Pressable
              key={c.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={c.name}
              onPress={() => onToggle(c.id)}
              style={styles.col}
            >
              <View style={[styles.colRing, { borderColor: on ? color.ink : color.border }]}>
                <View style={[styles.colDot, { backgroundColor: c.tone }]} />
              </View>
              <Text style={[styles.colName, on && { fontFamily: font.semibold }]}>{c.name}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  pickAny: { fontFamily: font.body, fontSize: 12, letterSpacing: 0, textTransform: 'none' },
  col: { minWidth: 58, alignItems: 'center', gap: 6 },
  colRing: { width: 58, height: 58, borderRadius: 29, borderWidth: 1, padding: 2 },
  colDot: { flex: 1, borderRadius: 26 },
  colName: { fontFamily: font.medium, fontSize: 11, color: color.ink },
});
