import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AISLES, STAPLES } from '@ladle/shared';

import { Basket, Check, Plus, ShareIcon } from '@/components/icons';
import { TAB_BAR_CLEARANCE } from '@/components/tab-bar';
import { Chip, CircleButton, Display, Eyebrow, Italic, PrimaryButton, SecondaryButton, Sheet } from '@/components/ui';
import {
  addManualItem,
  clearChecked,
  clearGroceries,
  getGroceryList,
  removeItem,
  setItemChecked,
  type ListItem,
} from '@/db/groceries';
import { getSettings, saveSettings, type Settings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { plural } from '@/lib/format';
import { color, font, space, type } from '@/theme';

export default function GroceriesScreen() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const settings = useDbQuery(getSettings, []);
  const staplesKey = settings?.staples.join('|');
  const list = useDbQuery(
    (d) => (settings ? getGroceryList(d, settings.staples) : Promise.resolve(null)),
    [staplesKey],
  );
  const [text, setText] = useState('');
  const [selected, setSelected] = useState<ListItem | null>(null);

  if (!settings || !list) return <View style={styles.screen} />;

  const { items } = list;
  const done = items.filter((i) => i.checked).length;
  const add = async () => {
    if (!text.trim()) return;
    await addManualItem(db, text);
    setText('');
  };
  const eyebrow = !items.length
    ? 'Nothing planned yet'
    : list.recipeCount === 0
      ? plural(items.length, 'item')
      : list.mealCount === list.recipeCount
        ? `From ${plural(list.mealCount, 'planned meal')}`
        : `From ${plural(list.recipeCount, 'recipe')}`;

  const share = () => {
    const lines: string[] = [];
    for (const aisle of AISLES) {
      const left = items.filter((i) => i.aisle === aisle && !i.checked);
      if (!left.length) continue;
      lines.push(aisle.toUpperCase(), ...left.map((i) => `• ${i.name}${i.qty ? ` — ${i.qty}` : ''}`), '');
    }
    Share.share({ message: lines.join('\n').trim() || 'All done!' });
  };

  const confirmClear = () =>
    Alert.alert('Clear the whole list?', 'Planned meals stay in Meals.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Clear list', style: 'destructive', onPress: () => clearGroceries(db) },
    ]);

  return (
    <View style={styles.screen}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: insets.top + 12,
          paddingBottom: TAB_BAR_CLEARANCE,
          paddingHorizontal: space.gutter,
          gap: 18,
        }}
      >
        <View style={styles.header}>
          <View style={{ gap: 4 }}>
            <Eyebrow>{eyebrow}</Eyebrow>
            <Display size={50} italic>
              Groceries
            </Display>
          </View>
          {items.length > 0 && (
            <CircleButton onPress={share} accessibilityLabel="Share list" style={{ marginBottom: 6 }}>
              <ShareIcon />
            </CircleButton>
          )}
        </View>

        {items.length > 0 && (
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={[type.bodyMedium, { fontSize: 13 }]}>
                {done} of {items.length} in cart
              </Text>
              <Text style={[type.small, { fontSize: 13 }]}>{items.length - done} to go</Text>
            </View>
            <View style={styles.progress}>
              <View
                style={{ width: `${Math.round((done / items.length) * 100)}%`, height: 4, backgroundColor: color.ink }}
              />
            </View>
          </View>
        )}

        <View style={styles.addRow}>
          <TextInput
            value={text}
            onChangeText={setText}
            onSubmitEditing={add}
            placeholder={items.length ? 'Add an item' : 'Add an item, e.g. coffee beans'}
            placeholderTextColor={color.muted}
            accessibilityLabel="Add an item"
            returnKeyType="done"
            blurOnSubmit={false}
            style={styles.addInput}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Add" onPress={add} style={styles.addBtn}>
            {items.length ? <Plus size={16} color={color.onInk} /> : <Text style={styles.addBtnText}>Add</Text>}
          </Pressable>
        </View>

        {items.length === 0 ? (
          <View style={styles.emptyCard}>
            <Basket size={28} strokeWidth={1.4} />
            <Display size={26} style={{ textAlign: 'center' }}>
              Your list <Italic>fills itself</Italic>
            </Display>
            <Text style={[type.small, { fontSize: 13, lineHeight: 19, textAlign: 'center' }]}>
              Plan meals for the week and every ingredient lands here, merged and sorted by aisle.
            </Text>
            <PrimaryButton
              label="Plan meals"
              onPress={() => router.navigate('/meals')}
              style={{ alignSelf: 'stretch', height: 52 }}
            />
          </View>
        ) : (
          <View style={{ gap: 22 }}>
            {AISLES.map((aisle) => {
              const inAisle = items.filter((i) => i.aisle === aisle);
              if (!inAisle.length) return null;
              return (
                <View key={aisle}>
                  <View style={styles.aisleHead}>
                    <Text style={styles.aisleName}>{aisle}</Text>
                    <Text style={type.small}>{plural(inAisle.length, 'item')}</Text>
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
            })}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {done > 0 && (
                <SecondaryButton label="Clear checked" onPress={() => clearChecked(db, items)} style={{ flex: 1 }} />
              )}
              <SecondaryButton label="Clear list" onPress={confirmClear} style={{ flex: 1 }} />
            </View>
          </View>
        )}

        <Staples settings={settings} />
      </ScrollView>

      <Sheet visible={selected !== null} onClose={() => setSelected(null)} label="Item actions">
        {selected && (
          <>
            <View style={{ gap: 2 }}>
              <Text style={type.bodyMedium}>{selected.name}</Text>
              {selected.from ? <Text style={type.small}>For {selected.from}</Text> : null}
            </View>
            <PrimaryButton
              label="Remove from list"
              tone="danger"
              onPress={() => {
                removeItem(db, selected);
                setSelected(null);
              }}
            />
            <SecondaryButton label="Cancel" onPress={() => setSelected(null)} />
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
      accessibilityActions={[{ name: 'longpress', label: 'Remove from list' }]}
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
      {item.qty ? <Text style={[type.body, { fontSize: 14, color: color.muted }]}>{item.qty}</Text> : null}
    </Pressable>
  );
}

function Staples({ settings }: { settings: Settings }) {
  const db = useSQLiteContext();
  const on = settings.staples;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ gap: 2 }}>
        <Display size={22}>
          Always <Italic>at home</Italic>
        </Display>
        <Text style={type.small}>We skip these on your lists. {on.length} selected</Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {STAPLES.map(({ label }) => {
          const sel = on.includes(label);
          return (
            <Chip
              key={label}
              label={label}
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
  header: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  progress: { height: 4, borderRadius: 2, backgroundColor: color.borderSoft, overflow: 'hidden' },
  addRow: {
    height: 54,
    borderRadius: 27,
    backgroundColor: color.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 16,
    paddingRight: 6,
  },
  addInput: { flex: 1, fontFamily: font.body, fontSize: 15, color: color.ink },
  addBtn: {
    minWidth: 42,
    height: 42,
    paddingHorizontal: 14,
    borderRadius: 21,
    backgroundColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addBtnText: { fontFamily: font.medium, fontSize: 14, color: color.onInk },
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
  boxOn: { backgroundColor: color.ink, borderColor: color.ink, borderWidth: 1 },
  itemName: { fontFamily: font.medium, fontSize: 15, color: color.ink },
  itemDone: { textDecorationLine: 'line-through', color: color.muted },
});
