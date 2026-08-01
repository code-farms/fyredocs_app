/**
 * ZIP extraction for annotate sessions (Phase 7). Multi-page pdf-to-image
 * jobs return one ZIP of page images; fflate (pure JS, Hermes-safe — no
 * native module, no rebuild) unpacks it into the cache dir. Bounded use
 * only: annotate sessions cap at 50 pages / 150 dpi, so whole-archive
 * in-memory extraction stays tractable on a phone.
 */

import { unzipSync } from 'fflate';
import * as FileSystem from 'expo-file-system/legacy';

const base64ToBytes = (b64: string): Uint8Array => {
  const bin = globalThis.atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
};

const bytesToBase64 = (bytes: Uint8Array): string => {
  let bin = '';
  const CHUNK = 8192;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return globalThis.btoa(bin);
};

/** Image entries of a ZIP listing in PAGE ORDER — pdftoppm zero-pads page
 *  indices, so a name sort is a page sort. Non-images are dropped. Pure. */
export const sortedImageEntries = (names: string[]): string[] =>
  names.filter((n) => /\.(png|jpe?g|tiff?)$/i.test(n)).sort();

/**
 * Extracts every image entry of a ZIP into the cache dir and returns their
 * uris in PAGE ORDER. Directories and non-image entries are skipped.
 */
export const unzipPageImages = async (zipUri: string, prefix: string): Promise<string[]> => {
  const b64 = await FileSystem.readAsStringAsync(zipUri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const entries = unzipSync(base64ToBytes(b64));
  const names = sortedImageEntries(
    Object.keys(entries).filter((n) => entries[n].length > 0)
  );

  const uris: string[] = [];
  for (let i = 0; i < names.length; i += 1) {
    const ext = names[i].split('.').pop()!.toLowerCase();
    const dest = `${FileSystem.cacheDirectory}${prefix}_p${String(i + 1).padStart(3, '0')}.${ext}`;
    await FileSystem.writeAsStringAsync(dest, bytesToBase64(entries[names[i]]), {
      encoding: FileSystem.EncodingType.Base64,
    });
    uris.push(dest);
  }
  return uris;
};
