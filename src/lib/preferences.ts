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
  /** OCR scope is English and Hindi (plus both, for mixed pages). */
  ocrLanguage: 'eng' | 'hin' | 'eng+hin';
  /** Capture resolution tier — 4:3 family only (live-quad alignment). */
  cameraQuality: 'standard' | 'high' | 'max';
  /** In-app notification feed polling — there are NO push notifications. */
  notificationsEnabled: boolean;
  /** Zero-fill file bytes before deletion (logical overwrite; see files.ts). */
  secureDelete: boolean;
  /** Auto-backup cadence (Phase 9). Foreground-only: runs on app open when
   *  due — there is no background execution on this runtime. */
  backupFrequency: 'off' | 'daily' | 'weekly';
  /** Viewer layout (Phase 11): continuous vertical scroll or single pages. */
  viewerMode: 'scroll' | 'paged';
  /** Viewer page theme (Phase 11) — rendered via a Skia color matrix.
   *  'auto' (Phase 21, the default) follows the app scheme: night when the
   *  app is dark, normal when light — so a dark UI never frames a blinding
   *  white page out of the box. Stored explicit choices are untouched. */
  viewerTheme: 'auto' | 'normal' | 'night' | 'sepia';
  /** Default read-aloud voice identifier (Phase 13); '' = system default.
   *  Free string — voice ids are device-enumerated, not statically known. */
  ttsVoice: string;
  /** Default read-aloud speed tier (Phase 13). */
  ttsRate: '0.75' | '1.0' | '1.25' | '1.5';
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
  viewerMode: 'scroll',
  viewerTheme: 'auto',
  ttsVoice: '',
  ttsRate: '1.0',
};

/** Merges a stored (possibly older/partial/corrupt) blob over the defaults —
 *  unknown keys dropped, missing keys defaulted, wrong-typed values reset. */
const BACKUP_FREQUENCIES = new Set(['off', 'daily', 'weekly']);
const VIEWER_MODES = new Set(['scroll', 'paged']);
const VIEWER_THEMES = new Set(['auto', 'normal', 'night', 'sepia']);
const TTS_RATES = new Set(['0.75', '1.0', '1.25', '1.5']);
/** Mirrors job-service's OCR allowlist — a stored value outside it (e.g.
 *  'deu' from before OCR was scoped to English + Hindi) would make every
 *  OCR job fail at creation, so it resets to the default. */
export const OCR_LANGUAGES = new Set(['eng', 'hin', 'eng+hin']);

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
  // The type check alone would admit any string here (e.g. from a newer
  // build's value on a downgraded install) — enum keys re-validate.
  if (!BACKUP_FREQUENCIES.has(out.backupFrequency as string)) {
    out.backupFrequency = DEFAULT_PREFERENCES.backupFrequency;
  }
  if (!VIEWER_MODES.has(out.viewerMode as string)) {
    out.viewerMode = DEFAULT_PREFERENCES.viewerMode;
  }
  if (!VIEWER_THEMES.has(out.viewerTheme as string)) {
    out.viewerTheme = DEFAULT_PREFERENCES.viewerTheme;
  }
  if (!TTS_RATES.has(out.ttsRate as string)) {
    out.ttsRate = DEFAULT_PREFERENCES.ttsRate;
  }
  if (!OCR_LANGUAGES.has(out.ocrLanguage as string)) {
    out.ocrLanguage = DEFAULT_PREFERENCES.ocrLanguage;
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

/** Numeric engine rate per read-aloud speed tier — the one conversion point
 *  (the captureJpegQuality pattern), shared by the viewer bar and the voice
 *  sample in settings. */
export const ttsRateValue = (tier: Preferences['ttsRate']): number => Number(tier);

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
