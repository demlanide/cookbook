import { addDatabaseChangeListener, useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { collectFinished, pendingJobCount } from '@/lib/import-jobs';

const EVERY_MS = 5_000;

/**
 * Picks up links the server finished reading after the import screen closed: on launch, when the
 * app comes back, and every few seconds while some are pending. Renders nothing.
 */
export function ImportRunner() {
  const db = useSQLiteContext();
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const tick = async () => {
      if (AppState.currentState !== 'active') return;
      await collectFinished(db).catch(() => undefined);
      if (!(await pendingJobCount(db)) && timer) {
        clearInterval(timer);
        timer = null;
      }
    };
    const watch = async () => {
      if (timer || !(await pendingJobCount(db))) return;
      timer = setInterval(tick, EVERY_MS);
      void tick();
    };
    void watch();
    const appState = AppState.addEventListener('change', (s) => s === 'active' && void watch());
    const changes = addDatabaseChangeListener(({ tableName }) => tableName === 'pending_imports' && void watch());
    return () => {
      appState.remove();
      changes.remove();
      if (timer) clearInterval(timer);
    };
  }, [db]);
  return null;
}
