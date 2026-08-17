/**
 * Library startup: migrate the database, enforce local trash retention,
 * and (deferred, off the critical path) sweep orphaned files. Called once
 * from the root layout; failures are logged, never fatal — a broken library
 * must not take the whole app down.
 */

import { sweepCacheDir } from '@/lib/cachePurge';

import { ready } from './db';
import { pruneActivity, purgeExpiredTrash, sweepOrphanFiles } from './store';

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
    }, 10_000);
  })();
};
