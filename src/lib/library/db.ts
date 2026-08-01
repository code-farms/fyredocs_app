/**
 * SQLite adapter — the ONLY file in the app that imports expo-sqlite. Keeps
 * the native surface to a lazy singleton + a migration runner so everything
 * above it (queryBuilder, store) stays pure and testable in Node.
 *
 * ENCRYPTION (Phase 8): app.json sets `useSQLCipher: true`, so builds made
 * after the next dev-client rebuild compile expo-sqlite against SQLCipher.
 * When secure randomness exists (expo-crypto, same rebuild), a per-device
 * key is minted into SecureStore and applied via `PRAGMA key` — which a
 * plain-SQLite build silently ignores, so this code is safe to ship before
 * the rebuild. First keyed open over a pre-encryption plaintext dev DB fails
 * the readability probe → the DB is recreated (acceptable: no shipped build
 * exists; dev data only).
 */

import { deleteDatabaseSync, openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';

import { secureRandomAvailable, secureRandomHex } from '@/lib/cryptoRandom';
import { MIGRATIONS } from './schema';

const DB_NAME = 'fyredocs-library.db';
const DB_KEY_STORE = 'fyredocs.db.key';

let db: SQLiteDatabase | null = null;
let migrated: Promise<void> | null = null;

/** 64-hex-char SQLCipher raw key from SecureStore, minted on first use.
 *  Null when the runtime can't make one securely (pre-rebuild). */
const getOrCreateDbKey = (): string | null => {
  if (!secureRandomAvailable) return null;
  try {
    const existing = SecureStore.getItem(DB_KEY_STORE);
    if (existing) return existing;
    const key = secureRandomHex(32);
    SecureStore.setItem(DB_KEY_STORE, key);
    return key;
  } catch {
    return null;
  }
};

const applyPragmas = (database: SQLiteDatabase): void => {
  // WAL keeps reads unblocked during writes; FKs enforce the folder/tag
  // cascade semantics the schema relies on. Set on every open — pragmas
  // are per-connection, not persisted. secure_delete zero-fills freed pages
  // (Phase 8) so deleted rows (incl. OCR text) leave the freelist too.
  database.execSync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;');
};

/** Opens (once) and returns the library database. */
export const getDb = (): SQLiteDatabase => {
  if (db) return db;

  const key = getOrCreateDbKey();
  let database = openDatabaseSync(DB_NAME);
  if (key) {
    // MUST be the first statement on the connection (SQLCipher contract).
    database.execSync(`PRAGMA key = "x'${key}'";`);
    try {
      database.getFirstSync('SELECT count(*) AS c FROM sqlite_master');
    } catch {
      // Keyed read failed → plaintext DB from before encryption was baked.
      // Recreate keyed (dev-only data; no shipped build predates this).
      try {
        database.closeSync();
      } catch {
        // Already unusable.
      }
      deleteDatabaseSync(DB_NAME);
      database = openDatabaseSync(DB_NAME);
      database.execSync(`PRAGMA key = "x'${key}'";`);
    }
  }
  applyPragmas(database);
  db = database;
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
