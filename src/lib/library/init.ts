/**
 * Library startup: migrate the database, enforce local trash retention,
 * and (deferred, off the critical path) sweep orphaned files. Called once
 * from the root layout; failures are logged, never fatal — a broken library
 * must not take the whole app down.
 */

import { sweepCacheDir } from '@/lib/cachePurge';

import { ready } from './db';
import { backfillDuplicateKeys, pruneActivity, purgeExpiredTrash, sweepOrphanFiles } from './store';

const TRASH_RETENTION_DAYS = 30;

export const initLibrary = (): void => {
  void (async () => {
    try {
      await ready();
      await purgeExpiredTrash(TRASH_RETENTION_DAYS);
    } catch (e) {
      console.warn('[library] init failed', e);
    }
    // Orphan + secure-temp sweeps are pure housekeeping — defer them well
    // past startup. At boot+10s no scan/annotate session or viewer holds
    // cache files, so the boot sweep can be aggressive (Phase 16).
    setTimeout(() => {
      void sweepOrphanFiles().catch(() => {});
      void sweepCacheDir('boot').catch(() => {});
      void pruneActivity().catch(() => {});
      void backfillInBatches();
    }, 10_000);
  })();
};

/** Duplicate-detection keys for rows that predate them (Phase 23): small
 *  batches with a pause between, so a big library never stalls the JS
 *  thread. Idempotent — each row is computed once (unreadable → ''). */
const backfillInBatches = async (): Promise<void> => {
  for (let i = 0; i < 200; i++) {
    try {
      if ((await backfillDuplicateKeys(25)) === 0) return;
    } catch {
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
};
