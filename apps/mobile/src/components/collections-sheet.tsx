import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Check, Close, Plus } from '@/components/icons';
import { CircleButton, Display, Italic, PrimaryButton, Sheet } from '@/components/ui';
import { createCollection, listCollections, setRecipeCollections } from '@/db/repo';
import { useDbQuery } from '@/db/use-db-query';
import { rich, t, tn } from '@/i18n';
import { saveToLabel } from '@/lib/format';
import { color, font } from '@/theme';
import { Line } from './line';

/** "Save to collections": pick any number; none means the recipe lives in the Library only. */
export function CollectionsSheet({
  visible,
  onClose,
  recipeId,
  recipeTitle,
  current,
  onSave,
}: {
  visible: boolean;
  onClose: () => void;
  recipeId?: string;
  recipeTitle: string;
  current: string[];
  /** Instead of updating a saved recipe: e.g. save a Discover recipe into these collections. */
  onSave?: (collectionIds: string[]) => Promise<void>;
}) {
  const db = useSQLiteContext();
  const collections = useDbQuery(listCollections, []) ?? [];
  const [picked, setPicked] = useState<Set<string>>(() => new Set(current));
  const [naming, setNaming] = useState(false);
  const [newName, setNewName] = useState('');

  // Reset to the saved state each time the sheet opens.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setPicked(new Set(current));
      setNaming(false);
      setNewName('');
    }
  }

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const addCollection = async () => {
    const name = newName.trim();
    if (!name) return;
    const id = await createCollection(db, name);
    setPicked((prev) => new Set(prev).add(id));
    setNaming(false);
    setNewName('');
  };

  const save = async () => {
    if (onSave) await onSave([...picked]);
    else if (recipeId) await setRecipeCollections(db, recipeId, [...picked]);
    onClose();
  };

  const names = collections.filter((c) => picked.has(c.id)).map((c) => c.name);

  return (
    <Sheet visible={visible} onClose={onClose} label={t('Save to collections')}>
      <View style={styles.head}>
        <View style={{ flex: 1, gap: 2 }}>
          <Display fit size={26}>
            {rich(t('Save to *collections*'), (s) => (
              <Italic>{s}</Italic>
            ))}
          </Display>
          <Text style={styles.sub} numberOfLines={1}>
            {recipeTitle}
          </Text>
        </View>
        <CircleButton onPress={onClose} accessibilityLabel={t('Close')} style={{ width: 40, height: 40 }}>
          <Close size={14} />
        </CircleButton>
      </View>

      <View accessibilityLabel={t('Collections, pick any')}>
        {collections.map((c) => {
          const on = picked.has(c.id);
          return (
            <Pressable
              key={c.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              onPress={() => toggle(c.id)}
              style={styles.row}
            >
              <View style={[styles.dot, { backgroundColor: c.tone }]} />
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={styles.name}>{c.name}</Text>
                <Line style={styles.count}>{tn(c.recipeCount, '{n} recipe', '{n} recipes')}</Line>
              </View>
              <View style={[styles.box, on ? styles.boxOn : styles.boxOff]}>
                {on && <Check size={12} color={color.onInk} strokeWidth={3} />}
              </View>
            </Pressable>
          );
        })}

        {naming ? (
          <View style={styles.newRow}>
            <TextInput
              autoFocus
              value={newName}
              onChangeText={setNewName}
              onSubmitEditing={addCollection}
              placeholder={t('e.g. Sunday brunch')}
              placeholderTextColor={color.muted}
              returnKeyType="done"
              accessibilityLabel={t('New collection name')}
              style={styles.input}
            />
            <Pressable onPress={addCollection} accessibilityRole="button" style={styles.addBtn}>
              <Line style={styles.addBtnText}>{t('Add')}</Line>
            </Pressable>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => setNaming(true)}
            style={[styles.row, { borderBottomWidth: 0 }]}
          >
            <View style={[styles.dot, styles.dashed]}>
              <Plus size={16} strokeWidth={1.8} />
            </View>
            <Line style={styles.name}>{t('New collection')}</Line>
          </Pressable>
        )}
      </View>

      <PrimaryButton label={saveToLabel(names)} onPress={save} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sub: { fontFamily: font.body, fontSize: 13, color: color.muted },
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  dot: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  dashed: { borderWidth: 1, borderStyle: 'dashed', borderColor: color.borderStrong },
  name: { fontFamily: font.medium, fontSize: 15, color: color.ink },
  count: { fontFamily: font.body, fontSize: 12, color: color.muted },
  box: { width: 24, height: 24, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: color.mark, borderWidth: 1, borderColor: color.mark },
  boxOff: { backgroundColor: color.bg, borderWidth: 1.5, borderColor: color.borderStrong },
  newRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  input: {
    flex: 1,
    height: 50,
    paddingHorizontal: 18,
    borderRadius: 25,
    borderWidth: 1.5,
    borderColor: color.ink,
    backgroundColor: color.surface,
    fontFamily: font.body,
    fontSize: 16,
    color: color.ink,
  },
  addBtn: {
    height: 50,
    paddingHorizontal: 18,
    borderRadius: 25,
    backgroundColor: color.tonal,
    justifyContent: 'center',
  },
  addBtnText: { fontFamily: font.medium, fontSize: 15, color: color.onTonal },
});
