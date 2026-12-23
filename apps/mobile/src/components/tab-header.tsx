import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { t } from '@/i18n';
import { color, font } from '@/theme';

import { Person } from './icons';
import { Display, Eyebrow } from './ui';

/**
 * The top of every tab: eyebrow, big italic title, the tab's own actions, and the account
 * button. Same height on every tab, so the account button sits in exactly the same spot.
 */
export function TabHeader({ eyebrow, title, actions }: { eyebrow: ReactNode; title: string; actions?: ReactNode }) {
  return (
    <View style={styles.header}>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={styles.eyebrow}>{typeof eyebrow === 'string' ? <Eyebrow>{eyebrow}</Eyebrow> : eyebrow}</View>
        <Display size={50} italic fit>
          {title}
        </Display>
      </View>
      <View style={styles.right}>
        {actions}
        <AccountButton />
      </View>
    </View>
  );
}

function AccountButton() {
  const account = useDbQuery(getSettings, [])?.account ?? null;
  const letters = initials(account?.name ?? account?.email ?? null);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={account ? t('Account and settings') : t('Settings and sign in')}
      hitSlop={6}
      onPress={() => router.push('/profile')}
      style={({ pressed }) => [styles.avatar, pressed && { opacity: 0.7 }]}
    >
      {letters ? <Text style={styles.avatarText}>{letters}</Text> : <Person size={20} color={color.onTonal} />}
    </Pressable>
  );
}

/** "Dana Smith" → "DS", "dana@x.com" → "D". */
function initials(name: string | null): string | null {
  const words = (name ?? '')
    .split('@')[0]
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (words.length === 0) return null;
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase();
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  // Fixed height so the title, and the account button beside it, land at the same spot on every tab.
  eyebrow: { height: 16, flexDirection: 'row', alignItems: 'center' },
  right: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: color.tonal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontFamily: font.displayItalic, fontSize: 15, color: color.onTonal },
});
