import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';

import { toneFor, type SourcePlatform } from '@dinnershelf/shared';

import { API_URL } from '@/lib/api';
import { color, font } from '@/theme';

const WITH_AVATARS: SourcePlatform[] = ['tiktok', 'instagram', 'youtube'];

/**
 * The creator's profile picture from the network they post on, over their initial on a
 * colored circle: the initial shows while it loads and stays when there is no picture.
 */
export function CreatorAvatar({ platform, handle, size }: { platform: SourcePlatform; handle: string; size: number }) {
  const name = handle.replace(/^@/, '');
  const uri =
    handle.startsWith('@') && WITH_AVATARS.includes(platform)
      ? `${API_URL}/discover/creators/${platform}/${encodeURIComponent(name.toLowerCase())}/avatar`
      : null;
  return (
    <View
      style={[
        styles.circle,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: toneFor(`${platform}:${handle.toLowerCase()}`) },
      ]}
    >
      <Text style={[styles.initial, { fontSize: Math.round(size * 0.38) }]}>{name.charAt(0).toUpperCase()}</Text>
      {uri && (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={150}
          cachePolicy="disk"
          accessibilityIgnoresInvertColors
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  initial: { fontFamily: font.displayItalic, color: color.onInk },
});
