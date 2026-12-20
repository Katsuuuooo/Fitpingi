import { drizzle } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import { openDatabaseSync } from 'expo-sqlite';

import migrations from './migrations/migrations';
import * as schema from './schema';

export const DB_NAME = 'fitpingi.db';

export const sqliteDb = openDatabaseSync(DB_NAME);

export const db = drizzle(sqliteDb, { schema });

let initPromise: Promise<void> | null = null;
let txQueue: Promise<unknown> = Promise.resolve();

/**
 * Applies required SQLite pragmas (`WAL`, `foreign_keys = ON`,
 * `recursive_triggers = ON`) and runs bundled Drizzle migrations idempotently.
 */
export async function initializeDatabase(): Promise<void> {
  if (initPromise === null) {
    initPromise = (async () => {
      await sqliteDb.execAsync(
        'PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON;',
      );
      await migrate(db, migrations);
    })().catch((error: unknown) => {
      initPromise = null;
      throw error;
    });
  }
  return initPromise;
}

/**
 * Executes `fn` inside a serialized `withTransactionAsync()` block on the main
 * connection so `PRAGMA foreign_keys = ON` remains enforced.
 *
 * NEVER use `withExclusiveTransactionAsync()` here because Expo SQLite opens
 * a separate connection without the main connection's `foreign_keys` pragma.
 */
export function runInTransaction<T>(fn: () => Promise<T>): Promise<T> {
  const run = async (): Promise<T> => {
    let hasResult = false;
    let result!: T;
    await sqliteDb.withTransactionAsync(async () => {
      result = await fn();
      hasResult = true;
    });
    if (!hasResult) {
      throw new Error('Transaction completed without returning a result.');
    }
    return result;
  };

  const next = txQueue.then(run, run);
  txQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}
