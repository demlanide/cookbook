import { getShareExtensionKey } from 'expo-share-intent';

/**
 * Links the share extension opens the app with go to /shared, which reads the shared
 * content and hands it to the import screen. Everything else routes as usual.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    if (path.includes(`dataUrl=${getShareExtensionKey()}`)) return '/shared';
    return path;
  } catch {
    return '/';
  }
}
