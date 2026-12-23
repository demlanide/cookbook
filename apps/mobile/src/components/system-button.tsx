import { Button, Host, Image } from '@expo/ui/swift-ui';
import { accessibilityLabel, buttonBorderShape, buttonStyle, controlSize, frame } from '@expo/ui/swift-ui/modifiers';
import type { ReactNode } from 'react';
import { Platform } from 'react-native';

import { Bookmark, ChevronLeft, Close, More, ShareIcon } from '@/components/icons';
import { CircleButton } from '@/components/ui';
import { color } from '@/theme';

const KINDS = {
  back: { symbol: 'chevron.left', icon: <ChevronLeft /> },
  close: { symbol: 'xmark', icon: <Close size={14} /> },
  share: { symbol: 'square.and.arrow.up', icon: <ShareIcon size={17} /> },
  more: { symbol: 'ellipsis', icon: <More /> },
  saved: { symbol: 'bookmark.fill', icon: <Bookmark filled /> },
} as const satisfies Record<string, { symbol: string; icon: ReactNode }>;

/**
 * Bar buttons as iOS draws them (iOS 26): a round glass button with the system symbol, the
 * same as Apple's own screens and sheets. Android keeps the app's round button.
 */
export function SystemButton({
  kind,
  label,
  onPress,
}: {
  kind: keyof typeof KINDS;
  label: string;
  onPress: () => void;
}) {
  if (Platform.OS === 'ios') {
    return (
      <Host matchContents>
        <Button
          role={kind === 'close' ? 'close' : undefined}
          onPress={onPress}
          modifiers={[
            buttonStyle('glass'),
            buttonBorderShape('circle'),
            controlSize('large'),
            accessibilityLabel(label),
          ]}
        >
          {/* The circle is drawn around the symbol, and symbols differ in size: in one square they all come out the same. */}
          <Image
            systemName={KINDS[kind].symbol}
            size={17}
            color={color.ink}
            modifiers={[frame({ width: 14, height: 14 })]}
          />
        </Button>
      </Host>
    );
  }
  return (
    <CircleButton onPress={onPress} accessibilityLabel={label} style={{ width: 40, height: 40 }}>
      {KINDS[kind].icon}
    </CircleButton>
  );
}
