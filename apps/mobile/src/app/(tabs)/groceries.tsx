import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AISLES, STAPLES, type Aisle } from '@dinnershelf/shared';

import { Basket, Check, ShareIcon } from '@/components/icons';
import { Pages } from '@/components/pages';
import { useTabClearance } from '@/components/tab-bar';
import { TabHeader } from '@/components/tab-header';
import { Chip, CircleButton, Display, Italic, PrimaryButton, SecondaryButton, Sheet } from '@/components/ui';
import {
  clearChecked,
  clearGroceries,
  getGroceryList,
  removeItem,
  setItemChecked,
  type ListItem,
} from '@/db/groceries';
import { getSettings, saveSettings, type Settings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { rich, t, tn } from '@/i18n';
import { useScreen } from '@/lib/screen';
import { color, font, type } from '@/theme';
import { Line } from '@/components/line';

export default function GroceriesScreen() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const clearance = useTabClearance();
  const { pages, broad } = useScreen();
  const settings = useDbQuery(getSettings, []);
  const staplesKey = settings?.staples.join('|');
  const list = useDbQuery(
    (d) => (settings ? getGroceryList(d, settings.staples) : Promise.resolve(null)),
    [staplesKey],
  );
  const [selected, setSelected] = useState<ListItem | null>(null);

  if (!settings || !list) return <View style={styles.screen} />;

  const { items } = list;
  const done = items.filter((i) => i.checked).length;
  const eyebrow = !items.length
    ? t('Nothing planned yet')
    : list.recipeCount === 0
      ? tn(items.length, '{n} item', '{n} items')
      : list.mealCount === list.recipeCount
        ? tn(list.mealCount, 'From {n} planned meal', 'From {n} planned meals')
        : tn(list.recipeCount, 'From {n} recipe', 'From {n} recipes');

  const share = () => {
    const lines: string[] = [];
    for (const aisle of AISLES) {
      const left = items.filter((i) => i.aisle === aisle && !i.checked);
      if (!left.length) continue;
      lines.push(t(aisle.toUpperCase()), ...left.map((i) => `• ${i.name}${i.qty ? ` — ${i.qty}` : ''}`), '');
    }
    Share.share({ message: lines.join('\n').trim() || t('All done!') });
  };

  const confirmClear = () =>
    Alert.alert(t('Clear the whole list?'), t('Planned meals stay in Meals.'), [
      { text: t('Keep it'), style: 'cancel' },
      { text: t('Clear list'), style: 'destructive', onPress: () => clearGroceries(db) },
    ]);

  const aisle = (aisle: Aisle) => {
    const inAisle = items.filter((i) => i.aisle === aisle);
    if (!inAisle.length) return null;
    return (
      <View key={aisle}>
        <View style={styles.aisleHead}>
          <Line style={styles.aisleName}>{t(aisle)}</Line>
          <Line style={type.small}>{tn(inAisle.length, '{n} item', '{n} items')}</Line>
        </View>
        {inAisle.map((it) => (
          <Item
            key={it.id}
            item={it}
            onToggle={() => setItemChecked(db, it, !it.checked)}
            onMore={() => setSelected(it)}
          />
        ))}
      </View>
    );
  };
  // Two columns of about the same length, in the order of the shop: the first one ends halfway through the list.
  const shown = AISLES.filter((a) => items.some((i) => i.aisle === a));
  const before = (n: number) => items.filter((i) => shown.slice(0, n).includes(i.aisle)).length;
  const half = shown.reduce(
    (best, _, n) =>
      Math.abs(before(n + 1) - items.length / 2) < Math.abs(before(best) - items.length / 2) ? n + 1 : best,
    0,
  );
  const first = shown.slice(0, half);
  const second = shown.slice(half);

  return (
    <View style={styles.screen}>
      <Pages
        keyboardShouldPersistTaps="handled"
        top={insets.top + 12}
        bottom={clearance}
        gap={18}
        left={
          <>
            <TabHeader
              eyebrow={eyebrow}
              title={t('Groceries')}
              actions={
                items.length > 0 && (
                  <CircleButton onPress={share} accessibilityLabel={t('Share list')}>
                    <ShareIcon />
                  </CircleButton>
                )
              }
            />

            {items.length > 0 && (
              <View style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Line style={[type.bodyMedium, { fontSize: 13 }]}>
                    {t('{done} of {total} in cart', { done, total: items.length })}
                  </Line>
                  <Line style={[type.small, { fontSize: 13 }]}>
                    {tn(items.length - done, '{n} to go', '{n} to go')}
                  </Line>
                </View>
                <View style={styles.progress}>
                  <View
                    style={{
                      width: `${Math.round((done / items.length) * 100)}%`,
                      height: 4,
                      backgroundColor: color.mark,
                    }}
                  />
                </View>
              </View>
            )}

            {items.length === 0 ? (
              <View style={styles.emptyCard}>
                <Basket size={28} strokeWidth={1.4} />
                <Display size={26} style={{ textAlign: 'center' }} fit>
                  {rich(t('Your list *fills itself*'), (s) => (
                    <Italic>{s}</Italic>
                  ))}
                </Display>
                <Text style={[type.small, { fontSize: 13, lineHeight: 19, textAlign: 'center' }]}>
                  {t('Plan meals for the week and every ingredient lands here, merged and sorted by aisle.')}
                </Text>
                <PrimaryButton
                  label={t('Plan meals')}
                  onPress={() => router.navigate('/meals')}
                  style={{ alignSelf: 'stretch', height: 52 }}
                />
              </View>
            ) : (
              pages && <View style={{ gap: 22 }}>{first.map(aisle)}</View>
            )}
          </>
        }
        right={
          <>
            {items.length > 0 && (
              <View style={{ gap: 22 }}>
                {broad ? (
                  <View style={{ flexDirection: 'row', gap: 28 }}>
                    <View style={{ flex: 1, gap: 22 }}>{first.map(aisle)}</View>
                    <View style={{ flex: 1, gap: 22 }}>{second.map(aisle)}</View>
                  </View>
                ) : (
                  (pages ? second : shown).map(aisle)
                )}
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  {done > 0 && (
                    <SecondaryButton
                      label={t('Clear checked')}
                      onPress={() => clearChecked(db, items)}
                      style={{ flex: 1 }}
                    />
                  )}
                  <SecondaryButton label={t('Clear list')} onPress={confirmClear} style={{ flex: 1 }} />
                </View>
              </View>
            )}

            <Staples settings={settings} />
          </>
        }
      />

      <Sheet visible={selected !== null} onClose={() => setSelected(null)} label={t('Item actions')}>
        {selected && (
          <>
            <View style={{ gap: 2 }}>
              <Text style={type.bodyMedium}>{selected.name}</Text>
              {selected.from ? <Line style={type.small}>{t('For {recipes}', { recipes: selected.from })}</Line> : null}
            </View>
            <PrimaryButton
              label={t('Remove from list')}
              tone="danger"
              onPress={() => {
                removeItem(db, selected);
                setSelected(null);
              }}
            />
            <SecondaryButton label={t('Cancel')} onPress={() => setSelected(null)} />
          </>
        )}
      </Sheet>
    </View>
  );
}

function Item({ item, onToggle, onMore }: { item: ListItem; onToggle: () => void; onMore: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: item.checked }}
      accessibilityLabel={`${item.name}${item.qty ? `, ${item.qty}` : ''}`}
      accessibilityActions={[{ name: 'longpress', label: t('Remove from list') }]}
      onAccessibilityAction={onMore}
      onPress={onToggle}
      onLongPress={onMore}
      style={styles.item}
    >
      <View style={[styles.box, item.checked && styles.boxOn]}>
        {item.checked && <Check size={12} color={color.onInk} />}
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[styles.itemName, item.checked && styles.itemDone]}>{item.name}</Text>
        {item.from ? (
          <Text style={type.small} numberOfLines={1}>
            {item.from}
          </Text>
        ) : null}
      </View>
      {item.qty ? <Line style={[type.body, { fontSize: 14, color: color.muted }]}>{item.qty}</Line> : null}
    </Pressable>
  );
}

function Staples({ settings }: { settings: Settings }) {
  const db = useSQLiteContext();
  const on = settings.staples;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ gap: 2 }}>
        <Display fit size={22}>
          {rich(t('Always *at home*'), (s) => (
            <Italic>{s}</Italic>
          ))}
        </Display>
        <Line style={type.small}>
          {t('We skip these on your lists.')} {tn(on.length, '{n} selected', '{n} selected')}
        </Line>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {STAPLES.map(({ label }) => {
          const sel = on.includes(label);
          return (
            <Chip
              key={label}
              label={t(label)}
              selected={sel}
              size={40}
              onPress={() => saveSettings(db, { staples: sel ? on.filter((s) => s !== label) : [...on, label] })}
            />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  progress: { height: 4, borderRadius: 2, backgroundColor: color.borderSoft, overflow: 'hidden' },
  emptyCard: {
    paddingVertical: 22,
    paddingHorizontal: 20,
    borderRadius: 28,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: color.borderStrong,
    alignItems: 'center',
    gap: 10,
  },
  aisleHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    paddingBottom: 6,
  },
  aisleName: { fontFamily: font.display, fontSize: 22, color: color.ink },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: color.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: color.mark, borderColor: color.mark, borderWidth: 1 },
  itemName: { fontFamily: font.medium, fontSize: 15, color: color.ink },
  itemDone: { textDecorationLine: 'line-through', color: color.muted },
});
