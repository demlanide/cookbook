import { Button, Host, Image } from '@expo/ui/swift-ui';
import { accessibilityLabel, buttonBorderShape, buttonStyle, controlSize, frame } from '@expo/ui/swift-ui/modifiers';

import type { SystemButtonProps } from '@/components/system-button';
import { color } from '@/theme';

const SYMBOL = {
  back: 'chevron.left',
  close: 'xmark',
  share: 'square.and.arrow.up',
  more: 'ellipsis',
  saved: 'bookmark.fill',
  add: 'plus',
  play: 'play.fill',
} as const;

/**
 * Bar buttons as iOS draws them (iOS 26): a round glass button with the system symbol, the
 * same as Apple's own screens and sheets.
 */
export function SystemButton({ kind, label, onPress }: SystemButtonProps) {
  return (
    // In the strip at the side of iPhone Duo the button is outside the safe area, and must still take taps.
    <Host matchContents ignoreSafeArea="all">
      <Button
        role={kind === 'close' ? 'close' : undefined}
        onPress={onPress}
        modifiers={[buttonStyle('glass'), buttonBorderShape('circle'), controlSize('large'), accessibilityLabel(label)]}
      >
        {/* The circle is drawn around the symbol, and symbols differ in size: in one square they all come out the same. */}
        <Image systemName={SYMBOL[kind]} size={17} color={color.ink} modifiers={[frame({ width: 14, height: 14 })]} />
      </Button>
    </Host>
  );
}
