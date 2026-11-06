import { addDatabaseChangeListener, useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { flushEvents } from '@/lib/events';
import { pullRecipeUpdates } from '@/lib/recipe-updates';
import { pendingChanges, syncNow } from '@/lib/sync';

const AFTER_CHANGE_MS = 3_000;
const EVERY_MS = 5 * 60_000;

/**
 * Syncs a signed-in library: on launch, when the app comes back, a few seconds after a local
 * change, and every five minutes while open. Also keeps copies of shared recipes up to date and
 * sends app events. Renders nothing.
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

  // Saved copies of shared recipes follow them (everyone, signed in or not): on launch and back in
  // the app, at most every few hours. Waiting events go out at the same moments.
  useEffect(() => {
    const run = () => {
      void flushEvents();
      if (Date.now() - lastUpdatePull < UPDATES_EVERY_MS) return;
      lastUpdatePull = Date.now();
      pullRecipeUpdates(db).catch(() => {
        lastUpdatePull = 0;
      });
    };
    run();
    const appState = AppState.addEventListener('change', (s) => s === 'active' && run());
    return () => appState.remove();
  }, [db]);

  return null;
}

const UPDATES_EVERY_MS = 6 * 60 * 60_000;
let lastUpdatePull = 0;
