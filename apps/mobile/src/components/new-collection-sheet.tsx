import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Close } from '@/components/icons';
import { CircleButton, Display, Eyebrow, Italic, PrimaryButton, Sheet } from '@/components/ui';
import { createCollection } from '@/db/repo';
import { rich, t } from '@/i18n';
import { color, font, type } from '@/theme';

/** "New collection": a name; the cover comes from the recipes added to it. */
export function NewCollectionSheet({
  visible,
  onClose,
  onCreated,
}: {
  visible: boolean;
  onClose: () => void;
  onCreated?: (id: string) => void;
}) {
  const db = useSQLiteContext();
  const [name, setName] = useState('');
  const create = async () => {
    if (!name.trim()) return;
    const id = await createCollection(db, name);
    setName('');
    onClose();
    if (onCreated) onCreated(id);
    else router.push(`/collection/${id}`);
  };
  return (
    <Sheet visible={visible} onClose={onClose} label={t('New collection')}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Display fit size={26}>
          {rich(t('New *collection*'), (s) => (
            <Italic>{s}</Italic>
          ))}
        </Display>
        <CircleButton onPress={onClose} accessibilityLabel={t('Close')} style={{ width: 40, height: 40 }}>
          <Close size={14} />
        </CircleButton>
      </View>
      <View style={{ gap: 6 }}>
        <Eyebrow>{t('Name')}</Eyebrow>
        <TextInput
          value={name}
          onChangeText={setName}
          onSubmitEditing={create}
          placeholder={t('e.g. Sunday brunch')}
          placeholderTextColor={color.muted}
          accessibilityLabel={t('Collection name')}
          autoFocus
          returnKeyType="done"
          style={styles.input}
        />
      </View>
      <Text style={type.small}>{t('The cover is made automatically from photos of the recipes you add.')}</Text>
      <PrimaryButton
        label={t('Create collection')}
        onPress={create}
        disabled={!name.trim()}
        style={!name.trim() && { opacity: 0.4 }}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: {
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
});
