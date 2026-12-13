import { addDatabaseChangeListener, useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { collectWidgetTaps, refreshWidgets } from '@/lib/widgets';

const AFTER_CHANGE_MS = 1_500;

/**
 * Keeps the home screen widgets current: brings in what was tapped on them (water, grocery ticks)
 * when the app opens or comes back, and repaints them a moment after anything in the library
 * changes or the app goes to the background. iOS only; renders nothing.
 */
export function WidgetRunner() {
  const db = useSQLiteContext();
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let busy = Promise.resolve();
    const run = (collect: boolean) => {
      busy = busy
        .then(async () => {
          if (collect) await collectWidgetTaps(db);
          await refreshWidgets(db);
        })
        .catch(() => undefined);
    };
    run(true);
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'active') run(true);
      else if (s === 'background') run(false);
    });
    const changes = addDatabaseChangeListener(({ tableName }) => {
      if (tableName.startsWith('sync_')) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => run(false), AFTER_CHANGE_MS);
    });
    return () => {
      appState.remove();
      changes.remove();
      if (timer) clearTimeout(timer);
    };
  }, [db]);
  return null;
}
