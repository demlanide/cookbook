import { addDatabaseChangeListener, useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { pendingChanges, syncNow } from '@/lib/sync';

const AFTER_CHANGE_MS = 3_000;
const EVERY_MS = 5 * 60_000;

/**
 * Syncs a signed-in library: on launch, when the app comes back, a few seconds after a local
 * change, and every five minutes while open. Renders nothing.
 */
export function SyncRunner() {
  const db = useSQLiteContext();
  const settings = useDbQuery(getSettings, []);
  const signedIn = !!settings?.account;

  useEffect(() => {
    if (!signedIn) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      syncNow(db);
    };
    run();

    const appState = AppState.addEventListener('change', (s) => s === 'active' && run());
    // Changes from the server don't land in the outbox, so applying them doesn't start another sync.
    const changes = addDatabaseChangeListener(({ tableName }) => {
      if (tableName.startsWith('sync_')) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        if ((await pendingChanges(db)) > 0) run();
      }, AFTER_CHANGE_MS);
    });
    const interval = setInterval(() => AppState.currentState === 'active' && run(), EVERY_MS);

    return () => {
      appState.remove();
      changes.remove();
      clearInterval(interval);
      if (timer) clearTimeout(timer);
    };
  }, [db, signedIn]);

  return null;
}
