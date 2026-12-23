import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Display, Eyebrow, Italic } from '@/components/ui';
import { t } from '@/i18n';
import { color, font, space } from '@/theme';

/** Stand-in for screens scheduled in a later build step, so navigation can be tried end to end. */
export function ComingSoon({ title, italic, note }: { title: string; italic: string; note: string }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: color.bg,
        paddingTop: insets.top + 18,
        paddingHorizontal: space.gutter,
        gap: 10,
      }}
    >
      <Eyebrow>{t('Coming soon')}</Eyebrow>
      <Display size={50}>
        {title}
        <Italic>{italic}</Italic>
      </Display>
      <Text style={{ fontFamily: font.body, fontSize: 15, lineHeight: 22, color: color.muted }}>{note}</Text>
    </View>
  );
}
