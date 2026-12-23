import { Image } from 'expo-image';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { toneFor, type DiscoverCard } from '@dinnershelf/shared';

import { Bookmark } from '@/components/icons';
import { t } from '@/i18n';
import { views } from '@/lib/format';
import { useScreen } from '@/lib/screen';
import { color, font } from '@/theme';
import { Line } from './line';

/** Creator photo from the post, or the recipe's tone while it loads or when the link has expired. */
export function DiscoverArt({
  card,
  style,
  children,
}: {
  card: Pick<DiscoverCard, 'id' | 'imageUrl'>;
  style: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  return (
    <View style={[{ backgroundColor: toneFor(card.id), overflow: 'hidden' }, style]}>
      {card.imageUrl && (
        <Image source={{ uri: card.imageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
      )}
      {children}
    </View>
  );
}

export function Pill({ children }: { children: ReactNode }) {
  return (
    <View style={styles.pill}>
      <Text style={styles.pillText}>{children}</Text>
    </View>
  );
}

const meta = (c: DiscoverCard, withCreator = true) =>
  [withCreator ? c.creator : null, c.kcal !== null ? t('{n} kcal', { n: c.kcal }) : null].filter(Boolean).join(' · ');

/** Tall card in the "Trending now" row, with a save button on the photo. */
export function TrendingCard({ card, saved, onSave }: { card: DiscoverCard; saved: boolean; onSave: () => void }) {
  return (
    <View style={{ width: 148 }}>
      <Pressable accessibilityRole="button" onPress={() => router.push(`/discover/${card.id}`)} style={{ gap: 8 }}>
        <DiscoverArt card={card} style={styles.tall}>
          {card.viewCount ? <Pill>{views(card.viewCount)}</Pill> : null}
        </DiscoverArt>
        <Text style={styles.title} numberOfLines={2}>
          {card.title}
        </Text>
        <Line style={styles.meta}>{saved ? t('Saved') : meta(card)}</Line>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          saved
            ? t('{title} is saved, open it', { title: card.title })
            : t('Save {title} to a collection', { title: card.title })
        }
        onPress={onSave}
        style={[styles.saveBtn, saved && { backgroundColor: color.tonal }]}
      >
        <Bookmark size={14} filled={saved} color={color.ink} />
      </Pressable>
    </View>
  );
}

/** Two-column grid card for lists. */
export function GridCard({ card, badge }: { card: DiscoverCard; badge?: string | null }) {
  const sub = [
    card.creator,
    card.totalMinutes ? t('{n} min', { n: card.totalMinutes }) : null,
    card.kcal !== null ? t('{n} kcal', { n: card.kcal }) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/discover/${card.id}`)}
      style={{ flex: 1, gap: 8 }}
    >
      <DiscoverArt card={card} style={styles.grid}>
        {badge ? <Pill>{badge}</Pill> : null}
      </DiscoverArt>
      <Text style={styles.title} numberOfLines={2}>
        {card.title}
      </Text>
      <Line style={styles.meta}>{sub}</Line>
    </Pressable>
  );
}

/** Arched card for "More from @creator". */
export function ArchCard({ card }: { card: DiscoverCard }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/discover/${card.id}`)}
      style={{ width: 132, gap: 8 }}
    >
      <DiscoverArt card={card} style={styles.arch} />
      <Text style={[styles.title, { fontSize: 15 }]} numberOfLines={2}>
        {card.title}
      </Text>
      <Line style={styles.meta}>
        {[
          card.totalMinutes ? t('{n} min', { n: card.totalMinutes }) : null,
          card.kcal !== null ? t('{n} kcal', { n: card.kcal }) : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </Line>
    </Pressable>
  );
}

/** Lays cards out two per row, four on a broad page. */
export function Grid({ cards, badge }: { cards: DiscoverCard[]; badge?: (c: DiscoverCard) => string | null }) {
  const columns = useScreen().broad ? 4 : 2;
  const rows: DiscoverCard[][] = [];
  for (let i = 0; i < cards.length; i += columns) rows.push(cards.slice(i, i + columns));
  return (
    <View style={{ gap: 18 }}>
      {rows.map((row) => (
        <View key={row[0].id} style={{ flexDirection: 'row', gap: 12 }}>
          {row.map((c) => (
            <GridCard key={c.id} card={c} badge={badge?.(c)} />
          ))}
          {Array.from({ length: columns - row.length }, (_, i) => (
            <View key={i} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  tall: { height: 170, borderRadius: 14 },
  grid: { height: 150, borderRadius: 14 },
  arch: {
    height: 120,
    borderTopLeftRadius: 60,
    borderTopRightRadius: 60,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
  },
  pill: {
    position: 'absolute',
    top: 8,
    left: 8,
    height: 24,
    paddingHorizontal: 9,
    borderRadius: 12,
    backgroundColor: color.bg,
    justifyContent: 'center',
  },
  pillText: { fontFamily: font.semibold, fontSize: 11, color: color.ink },
  title: { fontFamily: font.display, fontSize: 16, lineHeight: 19, color: color.ink },
  meta: { fontFamily: font.body, fontSize: 11, color: color.muted },
  saveBtn: {
    position: 'absolute',
    top: 130,
    right: 8,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: color.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
