/**
 * File management for the local library — the ONLY library file importing
 * expo-file-system. Bytes live under Paths.document/library (persistent,
 * survives OS cache pressure — unlike the cache dir where scans/downloads
 * are born); the database stores paths RELATIVE to that root because the
 * app container path changes on every install/update.
 *
 * Network downloads deliberately stay on the LEGACY downloadAsync: the job
 * download route 302s to a presigned URL and relies on the native cookie
 * jar, which the legacy API is proven to carry. The modern File/Directory
 * API handles all local filesystem operations.
 */

import { Directory, File, Paths } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';

const LIBRARY_ROOT = 'library';
const DOCS_DIR = 'docs';

let ensured = false;

/** The persistent library root; created (with intermediates) on first use. */
export const libraryDir = (): Directory => {
  const dir = new Directory(Paths.document, LIBRARY_ROOT, DOCS_DIR);
  if (!ensured) {
    dir.create({ intermediates: true, idempotent: true });
    ensured = true;
  }
  return dir;
};

/** Relative library path for a document's bytes. */
export const docRelPath = (docId: string, fileType: string): string =>
  `${DOCS_DIR}/${docId}.${fileType}`;

/** Resolves a DB-stored relative path to an absolute file:// URI. */
export const toAbsoluteUri = (relPath: string): string => {
  libraryDir(); // ensure the tree exists before anyone dereferences into it
  return new File(Paths.document, LIBRARY_ROOT, ...relPath.split('/')).uri;
};

const fileFor = (relPath: string): File => {
  libraryDir();
  return new File(Paths.document, LIBRARY_ROOT, ...relPath.split('/'));
};

/** Writes a UTF-8 text file into the library tree (TXT exports). Returns the
 *  byte size on disk. */
export const writeTextFile = (relPath: string, text: string): number => {
  const dest = fileFor(relPath);
  dest.write(text);
  return dest.size ?? 0;
};

/** Native MD5 of a library file (Phase 23 duplicate detection) — hashed
 *  in native code, never read into JS. Null when unreadable/missing. */
export const fileMd5 = (relPath: string): string | null => {
  try {
    return fileFor(relPath).md5;
  } catch {
    return null;
  }
};

/** Reads a UTF-8 text file from the library tree (saved notes and
 *  flashcard decks, Phase 23). */
export const readTextFile = (relPath: string): Promise<string> => fileFor(relPath).text();

/** Writes raw bytes into the library tree (Phase 14 on-device PDF writer).
 *  Returns the byte size on disk. */
export const writeBytesFile = (relPath: string, bytes: Uint8Array): number => {
  const dest = fileFor(relPath);
  dest.write(bytes);
  return dest.size ?? 0;
};

/** Writes bytes (or UTF-8 text) to a CACHE file and returns its file://
 *  uri — for outputs that need a real file but must NOT land in docs/
 *  (sweepOrphans reclaims anything there without a row): the
 *  password-protect upload leg, XFDF/JSON annotation exports. */
export const writeTempCacheFile = (name: string, content: Uint8Array | string): string => {
  const file = new File(Paths.cache, name);
  file.write(content);
  return file.uri;
};

// Saved signatures (Phase 7) live in a SIBLING of docs/ on purpose:
// sweepOrphans only walks the docs dir, so signature PNGs — which have no
// documents row referencing them — are never reclaimed as orphans.
const SIGNATURES_DIR = 'signatures';

let signaturesEnsured = false;

/** Relative library path for a saved signature's PNG bytes. */
export const signatureRelPath = (id: string): string => `${SIGNATURES_DIR}/${id}.png`;

/** Reads any file:// URI (a picked file, a cache download) as base64. */
export const readBase64Uri = (uri: string): Promise<string> =>
  LegacyFileSystem.readAsStringAsync(uri, { encoding: LegacyFileSystem.EncodingType.Base64 });

/** Reads a library file's bytes as base64 (signature PNGs → data URLs). */
export const readBase64File = (relPath: string): Promise<string> =>
  LegacyFileSystem.readAsStringAsync(fileFor(relPath).uri, {
    encoding: LegacyFileSystem.EncodingType.Base64,
  });

/** Writes base64 bytes (signature PNGs) into the library tree. */
export const writeBase64File = async (relPath: string, base64: string): Promise<void> => {
  if (!signaturesEnsured) {
    new Directory(Paths.document, LIBRARY_ROOT, SIGNATURES_DIR).create({
      intermediates: true,
      idempotent: true,
    });
    signaturesEnsured = true;
  }
  await LegacyFileSystem.writeAsStringAsync(fileFor(relPath).uri, base64, {
    encoding: LegacyFileSystem.EncodingType.Base64,
  });
};

/**
 * Downloads a job/document URL into the library. Two stages by design:
 * legacy downloadAsync (cookie jar) into cache, then a modern move into the
 * persistent tree — the row is only inserted after this returns, so the DB
 * never references bytes that aren't safely landed.
 */
export const downloadToLibrary = async (url: string, relPath: string): Promise<number> => {
  const temp = `${LegacyFileSystem.cacheDirectory}libdl_${Date.now()}`;
  const { uri, status } = await LegacyFileSystem.downloadAsync(url, temp);
  if (status < 200 || status >= 400) {
    await LegacyFileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
    throw new Error(`Download failed (HTTP ${status})`);
  }
  const dest = fileFor(relPath);
  await new File(uri).move(dest, { overwrite: true });
  return dest.size ?? 0;
};

/** Copies an existing local file (cache capture, picked file) into the library. */
export const copyIntoLibrary = async (srcUri: string, relPath: string): Promise<number> => {
  const dest = fileFor(relPath);
  await new File(srcUri).copy(dest, { overwrite: true });
  return dest.size ?? 0;
};

/** Copies bytes between two library paths (duplicate). */
export const copyWithinLibrary = async (srcRel: string, destRel: string): Promise<number> => {
  const dest = fileFor(destRel);
  await fileFor(srcRel).copy(dest, { overwrite: true });
  return dest.size ?? 0;
};

/** Best-effort delete; a missing file is not an error (purge is idempotent). */
/**
 * Deletes a library file. `secure` zero-fills the bytes first (Phase 8) —
 * an honest-best-effort logical overwrite: flash wear-leveling and
 * copy-on-write filesystems can retain physical remnants regardless, which
 * is why the setting's caption points at OS device encryption as the real
 * protection. The swallow-errors contract stays: a failed overwrite still
 * proceeds to delete.
 */
export const deleteLibraryFile = (relPath: string, opts?: { secure?: boolean }): void => {
  try {
    const file = fileFor(relPath);
    if (!file.exists) return;
    if (opts?.secure) secureWipeFile(file);
    file.delete();
  } catch {
    // Orphaned bytes are reclaimed by sweepOrphans; never fail a purge over this.
  }
};

/** Zero-fills a file's bytes in place — Phase 8's honest-best-effort logical
 *  overwrite, extracted in Phase 16 so the cache purge can reuse it. Never
 *  throws: a failed overwrite (locked/odd file) still lets the delete run. */
export const secureWipeFile = (file: File): void => {
  try {
    const size = file.size ?? 0;
    if (size > 0) file.write(new Uint8Array(size));
  } catch {
    // Best-effort by contract.
  }
};

/**
 * Deletes files in the docs dir that no database row references — the
 * cleanup half of the "DB is truth" ordering (writes land bytes first, so a
 * crash between file-write and row-insert leaves a harmless orphan).
 */
export const sweepOrphans = (referencedRelPaths: Set<string>): number => {
  let removed = 0;
  try {
    for (const entry of libraryDir().list()) {
      if (entry instanceof File) {
        const rel = `${DOCS_DIR}/${entry.name}`;
        if (!referencedRelPaths.has(rel)) {
          try {
            entry.delete();
            removed += 1;
          } catch {
            // Locked/odd file — skip; next sweep retries.
          }
        }
      }
    }
  } catch {
    // Directory unreadable — nothing to sweep.
  }
  return removed;
};
