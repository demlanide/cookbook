import { addDatabaseChangeListener, useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { ingestShareInbox, writeShareConfig } from '@/lib/share-inbox';

/**
 * Keeps the Share menu extension in step with the app: brings in recipes it saved whenever the
 * app opens or comes back, and refreshes what it needs (collections, session) after changes.
 */
export function ShareBridge() {
  const db = useSQLiteContext();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => writeShareConfig(db).catch(() => undefined), 500);
    };
    const ingest = () =>
      ingestShareInbox(db)
        .catch(() => 0)
        .then(refresh);

    ingest();
    const appState = AppState.addEventListener('change', (s) => s === 'active' && ingest());
    const changes = addDatabaseChangeListener(({ tableName }) => {
      if (tableName === 'collections' || tableName === 'recipes' || tableName === 'settings') refresh();
    });
    return () => {
      appState.remove();
      changes.remove();
      if (timer) clearTimeout(timer);
    };
  }, [db]);

  return null;
}
