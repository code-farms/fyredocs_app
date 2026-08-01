/**
 * Lockout math for the app lock (Phase 8). Pure — split from appLockStore
 * (which imports SecureStore, a native module) so this is Node-testable.
 */

/** Lockout after the Nth consecutive failure: none before 5, then 30s
 *  doubling per failure, capped at 8 minutes — time-boxed, never permanent:
 *  the lock must not brick the app. */
export const nextLockoutMs = (failures: number): number => {
  if (failures < 5) return 0;
  return Math.min(30_000 * 2 ** (failures - 5), 8 * 60_000);
};
