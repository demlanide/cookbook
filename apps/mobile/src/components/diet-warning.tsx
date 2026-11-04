import { Pressable, Text, View } from 'react-native';

import { Warning } from '@/components/icons';
import { color, font, type } from '@/theme';

/** Accent-outlined note for an allergen or diet clash, on the recipe and in cook mode. */
export function DietWarning({
  title,
  detail,
  action,
  onAction,
}: {
  title: string;
  detail?: string;
  /** Button on the right, e.g. "Swap". */
  action?: string;
  onAction?: () => void;
}) {
  return (
    <View
      accessibilityRole="alert"
      style={{
        paddingVertical: 12,
        paddingHorizontal: 14,
        borderRadius: 18,
        borderWidth: 1.5,
        borderColor: color.accent,
        flexDirection: 'row',
        gap: 12,
        alignItems: 'center',
      }}
    >
      <Warning size={18} color={color.accent} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text
          style={{ fontFamily: detail ? font.semibold : font.body, fontSize: 14, lineHeight: 19, color: color.ink }}
        >
          {title}
        </Text>
        {detail ? <Text style={[type.small, { lineHeight: 17 }]}>{detail}</Text> : null}
      </View>
      {action && onAction ? (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          style={{
            height: 36,
            paddingHorizontal: 14,
            borderRadius: 18,
            backgroundColor: color.ink,
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontFamily: font.medium, fontSize: 13, color: color.onInk }}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
