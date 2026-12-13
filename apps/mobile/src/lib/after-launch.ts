import { useEffect, useState } from 'react';

/**
 * True a moment after the first screen has drawn. Background work (sync, import pickup, recipe
 * updates) waits for it, so launching shows the app and its main buttons before anything loads.
 */
export function useAfterLaunch(delayMs = 1200) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    // The frame after this one is drawn; then a pause for the first touches to stay smooth.
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setReady(true), delayMs);
    });
    return () => {
      cancelAnimationFrame(frame);
      if (timer) clearTimeout(timer);
    };
  }, [delayMs]);
  return ready;
}
