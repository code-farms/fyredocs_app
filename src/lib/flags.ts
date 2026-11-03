/**
 * Feature flags (Phase 10). Capability detection (`skiaAvailable`,
 * `pdfRasterAvailable`, …) answers "does this runtime HAVE the module" —
 * this module answers "should this user SEE this yet". A gated feature
 * checks BOTH; see fyredocs_app/DESIGN.md before adding a third mechanism.
 *
 * Precedence: code defaults < remote (gateway env, cached) < local dev
 * override. Defaults are all TRUE — flags exist to turn things OFF in an
 * emergency without an app-store release; a false default would dark-launch
 * a shipped feature. Everything is fail-open and offline/guest-safe:
 * the remote fetch swallows every failure, and overrides are device-local
 * (the dev sheet can always un-brick a device).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import { apiJson } from '@/api/client';

const REMOTE_KEY = 'fyredocs.flags.remote.v1';
const OVERRIDES_KEY = 'fyredocs.flags.overrides.v1';

export interface FeatureFlags {
  /** Kill switch for the Phase 9 native PDF renderer (validates on-device
   *  only after a rebuild — this is its no-release rollback). */
  onDevicePdfRenderer: boolean;
  /** Cloud backup surfaces (auto-backup runner, settings, share-sheet action). */
  cloudBackup: boolean;
  /** Public share links (the create entry point client-side). */
  shareLinks: boolean;
  /** Entitlement STUB — there is no billing integration and no plan gate;
   *  isEntitled() reads this flag, honestly. Nothing is gated today. */
  premiumFeatures: boolean;
  /** Kill switch for Phase 13 read-aloud (gated on `speechAvailable` AND
   *  this flag — the standard capability+flag pair). */
  readAloud: boolean;
  /** Kill switch for the Phase 14 on-device PDF writer (page editor +
   *  offline image-to-pdf). pdf-lib is pure JS, so the capability half of
   *  the usual pair is vacuous — this flag alone gates the feature. */
  onDevicePdfWriter: boolean;
  /** Kill switch for the Phases 9/12 pdf.js text oracle (on-device text-layer
   *  extraction + on-page search highlights). Gated on `pdfOracleAvailable`
   *  AND this flag — react-native-webview is a new native module, so the
   *  capability validates on-device only after a rebuild. */
  pdfTextOracle: boolean;
  /** Kill switch for the local activity trail: gates BOTH recording (no
   *  activity_log writes, no outbox enqueue/flush) and the UI entry points
   *  (Activity screen, per-document timeline). Existing rows stay until
   *  retention prunes them — the flag stops the pen, not the archive. */
  activityTracking: boolean;
  /** Kill switch for the Phase 23 AI reading assistant (summarize, ask,
   *  explain, notes, flashcards, translate, rewrite). Gated on
   *  `aiAvailable()` AND this flag — the server-side model provider is the
   *  thing most likely to need an emergency off. */
  aiReading: boolean;
}

export const DEFAULT_FLAGS: FeatureFlags = {
  onDevicePdfRenderer: true,
  cloudBackup: true,
  shareLinks: true,
  premiumFeatures: true,
  readAloud: true,
  onDevicePdfWriter: true,
  pdfTextOracle: true,
  activityTracking: true,
  aiReading: true,
};

export type FlagName = keyof FeatureFlags;

/** Full merge over defaults: unknown keys dropped, wrong types reset. Pure. */
export const mergeFlags = (raw: unknown): FeatureFlags => {
  const out: FeatureFlags = { ...DEFAULT_FLAGS };
  if (typeof raw !== 'object' || raw === null) return out;
  const input = raw as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_FLAGS) as FlagName[]) {
    if (typeof input[key] === 'boolean') out[key] = input[key] as boolean;
  }
  return out;
};

/** Partial map of known-key booleans only (override layer shape). Pure. */
export const sanitizeOverrides = (raw: unknown): Partial<FeatureFlags> => {
  const out: Partial<FeatureFlags> = {};
  if (typeof raw !== 'object' || raw === null) return out;
  const input = raw as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_FLAGS) as FlagName[]) {
    if (typeof input[key] === 'boolean') out[key] = input[key] as boolean;
  }
  return out;
};

/** defaults < remote < overrides. Pure — the precedence contract, tested. */
export const resolveFlags = (
  remote: Partial<FeatureFlags> | null,
  overrides: Partial<FeatureFlags>
): FeatureFlags => ({
  ...DEFAULT_FLAGS,
  ...(remote ?? {}),
  ...overrides,
});

let remoteLayer: Partial<FeatureFlags> | null = null;
let overrideLayer: Partial<FeatureFlags> = {};
let snapshot: FeatureFlags = { ...DEFAULT_FLAGS };

const recompute = () => {
  snapshot = resolveFlags(remoteLayer, overrideLayer);
};

/** Effective flags — synchronous, for any consumer. */
export const getFlags = (): FeatureFlags => snapshot;

export const isFlagEnabled = (name: FlagName): boolean => snapshot[name];

/** Honest entitlement stub: a flag read, not a subscription check. */
export const isEntitled = (): boolean => snapshot.premiumFeatures;

/** Hydrates cached remote flags + overrides at boot. Failures = defaults. */
export const loadFlags = async (): Promise<FeatureFlags> => {
  try {
    const [remote, overrides] = await AsyncStorage.multiGet([REMOTE_KEY, OVERRIDES_KEY]);
    remoteLayer = remote[1] ? mergeFlags(JSON.parse(remote[1])) : null;
    overrideLayer = overrides[1] ? sanitizeOverrides(JSON.parse(overrides[1])) : {};
  } catch {
    remoteLayer = null;
    overrideLayer = {};
  }
  recompute();
  return snapshot;
};

/** Fetches the gateway's env-driven flags; every failure is swallowed —
 *  fail-open to whatever this device already has. */
export const refreshRemoteFlags = async (): Promise<void> => {
  try {
    const res = await apiJson<{ data: { flags?: unknown } }>('/api/config/flags');
    remoteLayer = mergeFlags(res.data?.flags);
    recompute();
    await AsyncStorage.setItem(REMOTE_KEY, JSON.stringify(remoteLayer)).catch(() => {});
  } catch {
    // Offline / endpoint absent — defaults or the last cache stand.
  }
};

export const getFlagOverrides = (): Partial<FeatureFlags> => ({ ...overrideLayer });

/** Sets (or clears, with null) one device-local override. Dev-sheet only. */
export const setFlagOverride = async (name: FlagName, value: boolean | null): Promise<void> => {
  if (value === null) delete overrideLayer[name];
  else overrideLayer[name] = value;
  recompute();
  await AsyncStorage.setItem(OVERRIDES_KEY, JSON.stringify(overrideLayer)).catch(() => {});
};

export const clearFlagOverrides = async (): Promise<void> => {
  overrideLayer = {};
  recompute();
  await AsyncStorage.removeItem(OVERRIDES_KEY).catch(() => {});
};
