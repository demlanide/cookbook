import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PageBar, PagePill, usePageTop } from '@/components/page-bar';
import { PrimaryButton } from '@/components/ui';
import { t } from '@/i18n';
import { useNarrow, useScreen } from '@/lib/screen';
import { color, font, space, type } from '@/theme';
import { Line } from './line';

/**
 * Frame for the onboarding steps: back, a 3-part progress bar and Skip on top, one action at the bottom.
 * The same screens open from Profile to change answers; then there is no progress or Skip.
 */
export function OnboardingStep({
  step,
  editing,
  onSkip,
  action,
  onAction,
  actionDisabled,
  intro,
  children,
}: {
  step: 1 | 2 | 3;
  editing: boolean;
  onSkip?: () => void;
  action: string;
  onAction: () => void;
  actionDisabled?: boolean;
  /** The question. Open wide it has the left page, and the answers the right one. */
  intro: ReactNode;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const pageTop = usePageTop();
  const { side, pages, page } = useScreen();
  const narrow = useNarrow();
  const content = { paddingTop: pageTop, paddingHorizontal: space.gutter, paddingBottom: 24, gap: 16 };
  const progress = !editing && (
    <View
      accessible
      accessibilityLabel={t('Step {n} of {total}', { n: step, total: 3 })}
      style={{ flexDirection: 'row', gap: 4, width: 96 }}
    >
      {[1, 2, 3].map((n) => (
        <View
          key={n}
          style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: n <= step ? color.mark : color.borderSoft }}
        />
      ))}
    </View>
  );
  const skip = !editing && onSkip && (
    <Pressable accessibilityRole="button" onPress={onSkip} hitSlop={8}>
      <Line style={[type.link, { fontSize: 15 }]}>{t('Skip')}</Line>
    </Pressable>
  );
  return (
    <View style={{ flex: 1, flexDirection: pages ? 'row' : 'column', backgroundColor: color.bg }}>
      {pages && (
        <ScrollView style={{ flexGrow: 0, flexShrink: 0, width: page }} contentContainerStyle={content}>
          {intro}
        </ScrollView>
      )}
      <View style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={content}>
          {/* The strip at the side takes only symbols; how far along, and the word, stay on the page. */}
          {!!side && !editing && (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              {progress}
              {skip}
            </View>
          )}
          <View style={[{ gap: 16 }, !pages && narrow]}>
            {!pages && intro}
            {children}
          </View>
        </ScrollView>
        <View
          style={{ paddingHorizontal: space.gutter, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 20) + 8 }}
        >
          <PrimaryButton label={action} onPress={onAction} disabled={actionDisabled} style={!pages && narrow} />
        </View>
      </View>
      <PageBar
        center={!side && progress}
        right={!side && !editing && onSkip && <PagePill label={t('Skip')} onPress={onSkip} />}
      />
    </View>
  );
}

export function NumberedList({ items, divided }: { items: string[]; divided?: boolean }) {
  return (
    <View style={{ gap: divided ? 0 : 10 }}>
      {items.map((text, i) => (
        <View
          key={i}
          style={[
            { flexDirection: 'row', gap: 14, alignItems: 'baseline' },
            divided && {
              paddingVertical: 10,
              borderBottomWidth: i < items.length - 1 ? 1 : 0,
              borderBottomColor: color.line,
            },
          ]}
        >
          <Text style={{ width: 18, fontFamily: font.displayItalic, fontSize: divided ? 20 : 16, color: color.accent }}>
            {i + 1}
          </Text>
          <Text style={[type.body, { flex: 1, lineHeight: 21 }]}>{text}</Text>
        </View>
      ))}
    </View>
  );
}
