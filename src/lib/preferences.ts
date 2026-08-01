/**
 * Device preferences (Phase 8). One AsyncStorage key, one typed shape, one
 * module snapshot — replacing the grow-a-key-per-feature pattern for
 * *defaults* (theme/appLock/activeOrg keep their own keys: they predate this
 * and carry their own semantics).
 *
 * The module-level snapshot exists for non-React consumers (the scanner's
 * capture path, purge helpers): reads are synchronous against the last
 * loaded/saved value, which the PreferencesProvider keeps fresh.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import type { FilterId } from '@/lib/scanner/filters';

const STORAGE_KEY = 'fyredocs.prefs.v1';

export interface Preferences {
  /** Bake the default filter onto new scans (off = ship originals). */
  autoEnhance: boolean;
  defaultFilter: FilterId;
  exportFormat: 'png' | 'jpg' | 'tiff';
  exportDpi: '150' | '300' | '600';
  compressionQuality: 'low' | 'medium' | 'high' | 'extreme';
  ocrLanguage: 'eng' | 'deu' | 'fra' | 'spa' | 'hin';
  /** Capture resolution tier — 4:3 family only (live-quad alignment). */
  cameraQuality: 'standard' | 'high' | 'max';
  /** In-app notification feed polling — there are NO push notifications. */
  notificationsEnabled: boolean;
  /** Zero-fill file bytes before deletion (logical overwrite; see files.ts). */
  secureDelete: boolean;
  /** Placeholder until Phase 9 (cloud sync) gives it meaning. */
  backupFrequency: 'off';
}

export const DEFAULT_PREFERENCES: Preferences = {
  autoEnhance: true,
  defaultFilter: 'auto',
  exportFormat: 'png',
  exportDpi: '150',
  compressionQuality: 'medium',
  ocrLanguage: 'eng',
  cameraQuality: 'high',
  notificationsEnabled: true,
  secureDelete: false,
  backupFrequency: 'off',
};

/** Merges a stored (possibly older/partial/corrupt) blob over the defaults —
 *  unknown keys dropped, missing keys defaulted, wrong-typed values reset. */
export const mergePreferences = (raw: unknown): Preferences => {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_PREFERENCES };
  const input = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...DEFAULT_PREFERENCES };
  for (const key of Object.keys(DEFAULT_PREFERENCES) as (keyof Preferences)[]) {
    const candidate = input[key];
    if (typeof candidate === typeof DEFAULT_PREFERENCES[key]) {
      out[key] = candidate;
    }
  }
  return out as unknown as Preferences;
};

/** JPEG factor per camera-quality tier. Used by BOTH the VisionCamera photo
 *  output and the EXIF-bake re-encode in ScanSessionContext — one value, or
 *  the lower one silently caps the other. */
export const captureJpegQuality = (tier: Preferences['cameraQuality']): number => {
  switch (tier) {
    case 'standard':
      return 0.85;
    case 'max':
      return 0.95;
    default:
      return 0.92;
  }
};

let snapshot: Preferences = { ...DEFAULT_PREFERENCES };

/** Last known preferences — synchronous, for non-React consumers. */
export const getPreferences = (): Preferences => snapshot;

export const loadPreferences = async (): Promise<Preferences> => {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    snapshot = mergePreferences(raw ? JSON.parse(raw) : null);
  } catch {
    snapshot = { ...DEFAULT_PREFERENCES };
  }
  return snapshot;
};

export const savePreferences = async (prefs: Preferences): Promise<void> => {
  snapshot = prefs;
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)).catch(() => {});
};
