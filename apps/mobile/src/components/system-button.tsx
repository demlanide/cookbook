import { Button, Host } from '@expo/ui/swift-ui';
import { buttonBorderShape, buttonStyle, controlSize, labelStyle } from '@expo/ui/swift-ui/modifiers';
import { Platform } from 'react-native';

import { ChevronLeft, Close } from '@/components/icons';
import { CircleButton } from '@/components/ui';

/**
 * Back and close as iOS draws them (iOS 26): a round glass button with the system symbol, the
 * same as Apple's own screens and sheets. Android keeps the app's round button.
 */
export function SystemButton({ kind, label, onPress }: { kind: 'back' | 'close'; label: string; onPress: () => void }) {
  if (Platform.OS === 'ios') {
    return (
      <Host matchContents>
        <Button
          role={kind === 'close' ? 'close' : undefined}
          systemImage={kind === 'close' ? 'xmark' : 'chevron.left'}
          label={label}
          onPress={onPress}
          modifiers={[buttonStyle('glass'), buttonBorderShape('circle'), labelStyle('iconOnly'), controlSize('large')]}
        />
      </Host>
    );
  }
  return (
    <CircleButton onPress={onPress} accessibilityLabel={label} style={{ width: 40, height: 40 }}>
      {kind === 'close' ? <Close size={14} /> : <ChevronLeft />}
    </CircleButton>
  );
}
