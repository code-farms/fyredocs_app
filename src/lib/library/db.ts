/**
 * SQLite adapter — the ONLY file in the app that imports expo-sqlite. Keeps
 * the native surface to a lazy singleton + a migration runner so everything
 * above it (queryBuilder, store) stays pure and testable in Node.
 */

import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

import { MIGRATIONS } from './schema';

let db: SQLiteDatabase | null = null;
let migrated: Promise<void> | null = null;

/** Opens (once) and returns the library database. */
export const getDb = (): SQLiteDatabase => {
  if (!db) {
    db = openDatabaseSync('fyredocs-library.db');
    // WAL keeps reads unblocked during writes; FKs enforce the folder/tag
    // cascade semantics the schema relies on. Set on every open — pragmas
    // are per-connection, not persisted.
    db.execSync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  }
  return db;
};

/**
 * Applies pending migrations exactly once per process. Every store call
 * awaits this, so callers can never observe a half-migrated database.
 */
export const ready = (): Promise<void> => {
  if (!migrated) {
    migrated = migrate(getDb());
  }
  return migrated;
};

const migrate = async (database: SQLiteDatabase): Promise<void> => {
  const row = await database.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  for (let v = current; v < MIGRATIONS.length; v += 1) {
    await database.withExclusiveTransactionAsync(async (txn) => {
      await txn.execAsync(MIGRATIONS[v]);
    });
    // PRAGMA can't take bind params; v is a loop index, not user input.
    await database.execAsync(`PRAGMA user_version = ${v + 1}`);
  }
};
