/**
 * Secure temp purge (Phase 16). The app writes decrypted bytes, rendered
 * pages, and flattened (redaction-carrying!) JPEGs into the cache from
 * several places and historically never swept them. This module sweeps
 * KNOWN filename patterns only — unknown files (picker copies, OS files)
 * are never touched — with age thresholds that protect live sessions:
 *
 * - boot (init.ts, +10s): nothing is live yet, so known prefixes sweep at
 *   any age. iOS raster strays (bare uuid.png at the DOCUMENTS root — the
 *   native renderer writes there, not to cache) are also boot-only sweeps.
 * - background: scan/annotate sessions and the viewer's rendered pages may
 *   be live, so known prefixes only sweep at ≥12h.
 * - `libdl_` staging files are in-flight downloads: ≥1h in BOTH contexts.
 *
 * Deletion honours the secureDelete preference (zero-fill via Phase 8's
 * secureWipeFile). Everything is per-file try/catch — pure housekeeping,
 * never fatal (the init.ts contract).
 */

import { Directory, File, Paths } from 'expo-file-system';

import { secureWipeFile } from '@/lib/library/files';
import { getPreferences } from '@/lib/preferences';

export type SweepContext = 'boot' | 'background';

const HOUR_MS = 60 * 60 * 1000;
const BACKGROUND_MIN_AGE_MS = 12 * HOUR_MS;
const LIBDL_MIN_AGE_MS = 1 * HOUR_MS;

/** Known cache writers, by filename pattern:
 *  annotate_ (zip.ts page images), annotated_ (flattenPage bakes — these
 *  carry burned-in redactions), enhanced_/blank_ (scan session bakes),
 *  image-to-pdf temp, `pages-` subsets (Phase 6 share/print page ranges —
 *  real document content, so they MUST be swept; shape owned by
 *  subsetCacheName in library/pageSubset.ts), annotation exports, AI exports
 *  (`ai-export-` vCards / expense + table CSVs — contacts and spending;
 *  shape owned by aiExportName in ai/exportActions.ts), and
 *  downloadToCache's `<epochMs>_<name>` files (12+ digits — no user file
 *  starts that way), and the exam resizer's outputs (`fyredocs-<exam>-<asset>.jpg`)
 *  plus its white-flattened PNG temps (`exam-flat-<epochMs>.jpg`; examImage.ts). */
const KNOWN_PATTERNS: RegExp[] = [
  /^annotate_/,
  /^annotated_/,
  /^enhanced_/,
  /^blank_/,
  /^image-to-pdf-\d+\.pdf$/,
  /^extract-chunk-\d+\.pdf$/,
  /^pages-\d{12,}-/,
  /\.annotations\.(xfdf|json)$/,
  /^ai-export-\d{12,}-/,
  /^\d{12,}_/,
  /^fyredocs-[a-z]+-(photo|signature|image)\.jpg$/,
  /^exam-flat-\d{12,}\.jpg$/,
];

const LIBDL_PATTERN = /^libdl_\d+$/;

/** Thumbnail-cache retention (Phase 17): thumbs are a CACHE worth keeping —
 *  they only age out, in both contexts. NOTE: the dir name mirrors
 *  THUMBS_DIR in src/lib/pdf/thumbCache.ts. */
const THUMBS_DIR_NAME = 'thumbs';
const THUMB_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Pure sweep decision for a file inside the thumbs/ subdir. */
export const shouldSweepThumb = (ageMs: number): boolean => ageMs >= THUMB_MAX_AGE_MS;

/** Pure sweep decision for a CACHE-root file — exported for tests. */
export const shouldSweep = (name: string, ageMs: number, context: SweepContext): boolean => {
  if (LIBDL_PATTERN.test(name)) return ageMs >= LIBDL_MIN_AGE_MS;
  if (!KNOWN_PATTERNS.some((re) => re.test(name))) return false;
  return context === 'boot' ? true : ageMs >= BACKGROUND_MIN_AGE_MS;
};

/** Bare `<uuid>.png` at the Documents ROOT — only the native PDF raster
 *  module writes these (iOS puts rendered pages there, not in cache; a
 *  missed closePdf strands them). Never matches `library/` or user names. */
export const isRasterStray = (name: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$/i.test(name);

const removeFile = (file: File, secure: boolean): number => {
  const size = file.size ?? 0;
  if (secure) secureWipeFile(file);
  file.delete();
  return size;
};

/**
 * Sweeps the cache dir (and, at boot, Documents-root raster strays).
 * Returns what was reclaimed. Never throws.
 */
export const sweepCacheDir = async (
  context: SweepContext
): Promise<{ removed: number; bytes: number }> => {
  let removed = 0;
  let bytes = 0;
  const secure = getPreferences().secureDelete;
  const now = Date.now();
  const ageOf = (file: File): number => {
    // A null mtime is unknowable — treat as infinitely old (sweepable).
    const mtime = file.modificationTime;
    return mtime == null ? Number.POSITIVE_INFINITY : Math.max(0, now - mtime);
  };

  try {
    for (const entry of new Directory(Paths.cache).list()) {
      try {
        if (entry instanceof File) {
          if (shouldSweep(entry.name, ageOf(entry), context)) {
            bytes += removeFile(entry, secure);
            removed += 1;
          }
        } else if (entry instanceof Directory && entry.name === THUMBS_DIR_NAME) {
          // Two-tier thumbnail cache (thumbCache.ts): age out, never wipe —
          // fresh thumbnails are the point of the cache.
          for (const inner of entry.list()) {
            if (!(inner instanceof File)) continue;
            if (shouldSweepThumb(ageOf(inner))) {
              bytes += removeFile(inner, secure);
              removed += 1;
            }
          }
        } else if (entry instanceof Directory && entry.name === 'ImageManipulator') {
          // expo-image-manipulator's module-owned output dir: every file in
          // it is a re-encode temp, so the sweep is name-agnostic (same age
          // thresholds as the known prefixes).
          for (const inner of entry.list()) {
            if (!(inner instanceof File)) continue;
            const age = ageOf(inner);
            if (context === 'boot' || age >= BACKGROUND_MIN_AGE_MS) {
              bytes += removeFile(inner, secure);
              removed += 1;
            }
          }
        }
      } catch {
        // One locked/odd entry must not stop the sweep.
      }
    }
  } catch {
    // Cache dir unreadable — nothing to sweep.
  }

  if (context === 'boot') {
    try {
      // Top level only — library/ is a Directory entry and never descends.
      for (const entry of new Directory(Paths.document).list()) {
        try {
          if (entry instanceof File && isRasterStray(entry.name)) {
            bytes += removeFile(entry, secure);
            removed += 1;
          }
        } catch {
          // Skip; next boot retries.
        }
      }
    } catch {
      // Documents dir unreadable — skip.
    }
  }

  return { removed, bytes };
};
