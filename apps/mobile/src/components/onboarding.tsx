import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChevronLeft } from '@/components/icons';
import { CircleButton, PrimaryButton } from '@/components/ui';
import { color, font, space, type } from '@/theme';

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
  children,
}: {
  step: 1 | 2 | 3;
  editing: boolean;
  onSkip?: () => void;
  action: string;
  onAction: () => void;
  actionDisabled?: boolean;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + 8,
          paddingHorizontal: space.gutter,
          paddingBottom: 24,
          gap: 16,
        }}
      >
        <View style={{ height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <CircleButton onPress={() => router.back()} accessibilityLabel="Back">
            <ChevronLeft />
          </CircleButton>
          {!editing && (
            <View
              accessible
              accessibilityLabel={`Step ${step} of 3`}
              style={{ flexDirection: 'row', gap: 4, width: 96 }}
            >
              {[1, 2, 3].map((n) => (
                <View
                  key={n}
                  style={{
                    flex: 1,
                    height: 4,
                    borderRadius: 2,
                    backgroundColor: n <= step ? color.mark : color.borderSoft,
                  }}
                />
              ))}
            </View>
          )}
          {!editing && onSkip ? (
            <Pressable accessibilityRole="button" onPress={onSkip} hitSlop={8}>
              <Text style={[type.link, { fontSize: 15 }]}>Skip</Text>
            </Pressable>
          ) : (
            <View style={{ width: 44 }} />
          )}
        </View>
        {children}
      </ScrollView>
      <View style={{ paddingHorizontal: space.gutter, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 20) + 8 }}>
        <PrimaryButton label={action} onPress={onAction} disabled={actionDisabled} />
      </View>
    </View>
  );
}

export function NumberedList({ items, divided }: { items: string[]; divided?: boolean }) {
  return (
    <View style={{ gap: divided ? 0 : 10 }}>
      {items.map((text, i) => (
        <View
          key={text}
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
