import { Pressable, StyleSheet, Text, View } from 'react-native';

import { WATER_GLASS_ML } from '@dinnershelf/shared';

import { Drop } from '@/components/icons';
import { Eyebrow } from '@/components/ui';
import { num, t, tn } from '@/i18n';
import { color, font, type } from '@/theme';
import { Line } from './line';

/** A day's water, in glasses: − and +, or tap a drop. Its own card in Meals, apart from food. */
export function WaterCard({
  glasses,
  goal,
  onChange,
}: {
  glasses: number;
  goal: number;
  onChange: (n: number) => void;
}) {
  const shown = Math.max(goal, glasses);
  const liters = (glasses * WATER_GLASS_ML) / 1000;
  return (
    <View style={styles.card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Eyebrow>{t('Water')}</Eyebrow>
          <Line style={type.bodyMedium}>
            {tn(goal, '{glasses} of {n} glass', '{glasses} of {n} glasses', { glasses })}{' '}
            <Text style={type.small}>· {t('{n} l', { n: num(liters, 3) })}</Text>
          </Line>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('One glass less')}
          disabled={glasses === 0}
          onPress={() => onChange(glasses - 1)}
          style={[styles.btn, glasses === 0 && { opacity: 0.35 }]}
        >
          <Text style={styles.btnText}>−</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('One more glass, {n} ml', { n: WATER_GLASS_ML })}
          onPress={() => onChange(glasses + 1)}
          style={[styles.btn, { backgroundColor: color.tonal, borderColor: color.tonal }]}
        >
          <Text style={[styles.btnText, { color: color.onTonal }]}>+</Text>
        </Pressable>
      </View>
      <View style={styles.drops} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {Array.from({ length: shown }, (_, k) => (
          <Pressable key={k} onPress={() => onChange(k + 1 === glasses ? k : k + 1)} style={styles.drop}>
            <Drop size={20} color={k < glasses ? color.mark : color.borderStrong} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, borderRadius: 22, backgroundColor: color.surface, gap: 10 },
  btn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: { fontFamily: font.medium, fontSize: 20, lineHeight: 24, color: color.ink },
  drops: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  drop: { width: 30, height: 34, alignItems: 'center', justifyContent: 'center' },
});
