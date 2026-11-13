import { router, usePathname, useRootNavigationState } from 'expo-router';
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
  // Another share while the import screen is open takes its place instead of stacking a second one;
  // the link it was reading carries on and is saved when ready (the screen hands it to the ImportRunner).
  const onImport = usePathname() === '/import';
  const open = onImport ? router.replace : router.push;

  useEffect(() => {
    if (!hasShareIntent || !ready) return;
    const images = (shareIntent.files ?? []).filter((f) => f.mimeType?.startsWith('image/'));
    const url = shareIntent.webUrl ?? shareIntent.text?.match(/https?:\/\/\S+/)?.[0] ?? null;
    if (images.length) {
      offerSharedImages(
        images.slice(0, MAX_SCREENSHOTS).map((f) => ({ uri: f.path, width: f.width ?? 0, height: f.height ?? 0 })),
      );
      open({ pathname: '/import', params: { mode: 'photos' } });
    } else if (url) {
      open({ pathname: '/import', params: { url } });
    }
    resetShareIntent();
  }, [hasShareIntent, ready, shareIntent, resetShareIntent, open]);

  return null;
}
