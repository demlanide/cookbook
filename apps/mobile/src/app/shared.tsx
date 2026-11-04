import { router } from 'expo-router';
import { useShareIntentContext } from 'expo-share-intent';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { setSharedImages } from '@/lib/share-handoff';
import { color } from '@/theme';

/**
 * Landing spot for "Share → Dinner Shelf": a link opens the link import, images open the
 * screenshot import, anything else just opens the library.
 */
export default function SharedScreen() {
  const { hasShareIntent, shareIntent, resetShareIntent, isReady } = useShareIntentContext();

  useEffect(() => {
    if (!isReady) return;
    if (!hasShareIntent) {
      router.replace('/');
      return;
    }
    const images = (shareIntent.files ?? [])
      .filter((f) => f.mimeType?.startsWith('image/'))
      .map((f) => ({ uri: f.path, width: f.width ?? 0, height: f.height ?? 0 }));
    const link = shareIntent.webUrl ?? shareIntent.text ?? null;
    resetShareIntent();
    if (images.length) {
      setSharedImages(images);
      router.replace({ pathname: '/import', params: { from: 'share-images' } });
    } else if (link) {
      router.replace({ pathname: '/import', params: { url: link } });
    } else {
      router.replace('/');
    }
  }, [isReady, hasShareIntent, shareIntent, resetShareIntent]);

  return (
    <View style={{ flex: 1, backgroundColor: color.bg, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator color={color.ink} />
    </View>
  );
}
