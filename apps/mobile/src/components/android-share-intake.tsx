import { router, useRootNavigationState } from 'expo-router';
import { useShareIntent } from 'expo-share-intent';
import { useEffect } from 'react';

import { MAX_SCREENSHOTS } from '@/lib/photos';
import { offerSharedImages } from '@/lib/shared-images';

/**
 * Android's Share menu: a link opens the import screen and starts reading it, screenshots open it
 * on the screenshot tab. (iOS has its own Share extension.) Renders nothing.
 */
export function AndroidShareIntake() {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent({ resetOnBackground: true });
  const ready = !!useRootNavigationState()?.key;

  useEffect(() => {
    if (!hasShareIntent || !ready) return;
    const images = (shareIntent.files ?? []).filter((f) => f.mimeType?.startsWith('image/'));
    const url = shareIntent.webUrl ?? shareIntent.text?.match(/https?:\/\/\S+/)?.[0] ?? null;
    if (images.length) {
      offerSharedImages(
        images.slice(0, MAX_SCREENSHOTS).map((f) => ({ uri: f.path, width: f.width ?? 0, height: f.height ?? 0 })),
      );
      router.push({ pathname: '/import', params: { mode: 'photos' } });
    } else if (url) {
      router.push({ pathname: '/import', params: { url } });
    }
    resetShareIntent();
  }, [hasShareIntent, ready, shareIntent, resetShareIntent]);

  return null;
}
