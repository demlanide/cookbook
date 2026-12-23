import type { ReactNode } from 'react';

import { Bookmark, ChevronLeft, Close, More, Play, Plus, ShareIcon } from '@/components/icons';
import { CircleButton } from '@/components/ui';

export type SystemButtonProps = {
  kind: 'back' | 'close' | 'share' | 'more' | 'saved' | 'add' | 'play';
  label: string;
  onPress: () => void;
};

const ICON: Record<SystemButtonProps['kind'], ReactNode> = {
  back: <ChevronLeft />,
  close: <Close size={14} />,
  share: <ShareIcon size={17} />,
  more: <More />,
  saved: <Bookmark filled />,
  add: <Plus size={16} />,
  play: <Play size={14} />,
};

/**
 * The app's own round button, on Android. iOS has its system one in system-button.ios.tsx, a file of its
 * own because a release build also loads the screens outside iOS, where SwiftUI views can't be.
 */
export function SystemButton({ kind, label, onPress }: SystemButtonProps) {
  return (
    <CircleButton onPress={onPress} accessibilityLabel={label} style={{ width: 40, height: 40 }}>
      {ICON[kind]}
    </CircleButton>
  );
}
