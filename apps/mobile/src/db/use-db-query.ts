import { addDatabaseChangeListener, useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useEffect, useState } from 'react';

/**
 * Runs `query` and re-runs it whenever any table in the database changes,
 * so screens stay in sync after edits made elsewhere (sheets, other tabs).
 * Requires `enableChangeListener` on the SQLiteProvider.
 */
export function useDbQuery<T>(query: (db: SQLiteDatabase) => Promise<T>, deps: unknown[]): T | undefined {
  const db = useSQLiteContext();
  const [data, setData] = useState<T>();
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const sub = addDatabaseChangeListener(() => setVersion((v) => v + 1));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    let alive = true;
    query(db).then(
      (result) => {
        if (alive) setData(result);
      },
      (err) => {
        // After unmount (a reload closes the database first) the answer no longer matters.
        if (alive) console.error('Database query failed', err);
      },
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, version, ...deps]);

  return data;
}
