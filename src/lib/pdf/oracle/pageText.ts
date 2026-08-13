/**
 * The caching layer screens actually call (Phases 9/12): slices ONE page out
 * of a document with pdf-lib, hands it to the oracle, and LRU-caches the
 * result. Returns null — never throws — when the capability or flag is off,
 * so every consumer degrades to its pre-oracle behaviour with no branching.
 *
 * Two memory rules, both learned elsewhere in this codebase:
 * - A 25 MB document is a ~33 MB base64 string; reading it per page would
 *   multiply that by the page count. The document's bytes are memoized per
 *   docId (one entry — sessions read one document at a time) and dropped on
 *   memory warning.
 * - What crosses the WebView bridge is the SLICED page, a few hundred KB at
 *   worst, never the whole document.
 */

import { isFlagEnabled } from '@/lib/flags';
import { readBase64File } from '@/lib/library/files';
import type { LocalDocument } from '@/lib/library/types';
import { onMemoryWarning } from '@/lib/memoryPressure';
import { extractPageRange, readPdfPageInfo, WRITER_MAX_BYTES } from '@/lib/pdf/writer';
import { extractPageText, pdfOracleAvailable, PdfOracleError, type PageText } from './index';

type OracleDoc = Pick<LocalDocument, 'id' | 'filePath' | 'fileType' | 'fileSize'>;

const PAGE_CACHE_MAX = 8;

const pageCache = new Map<string, PageText>(); // insertion order = LRU
let docBytes: { docId: string; base64: string; pageCount: number; encrypted: boolean } | null =
  null;

onMemoryWarning(() => {
  pageCache.clear();
  docBytes = null;
});

/** True when the oracle can serve requests in this runtime + rollout. */
export const textOracleEnabled = (): boolean =>
  pdfOracleAvailable && isFlagEnabled('pdfTextOracle');

const loadDoc = async (doc: OracleDoc) => {
  if (docBytes?.docId === doc.id) return docBytes;
  const base64 = await readBase64File(doc.filePath);
  const info = await readPdfPageInfo(base64);
  docBytes = { docId: doc.id, base64, pageCount: info.pageCount, encrypted: info.encrypted };
  return docBytes;
};

/** Page count + encryption for the oracle's own gating. Throws pdf-lib errors. */
export const oracleDocInfo = async (
  doc: OracleDoc
): Promise<{ pageCount: number; encrypted: boolean } | null> => {
  if (!textOracleEnabled() || doc.fileType !== 'pdf' || doc.fileSize > WRITER_MAX_BYTES) {
    return null;
  }
  const loaded = await loadDoc(doc);
  return { pageCount: loaded.pageCount, encrypted: loaded.encrypted };
};

/**
 * Text + glyph geometry for one page, or null when the oracle is off, the
 * document is out of scope (non-PDF, oversized, ENCRYPTED — a page sliced
 * with ignoreEncryption keeps encrypted content streams and pdf.js returns
 * junk), or the page fails to parse. Cached ~8 pages, keyed docId:page.
 */
export const pageTextFor = async (doc: OracleDoc, pageIndex: number): Promise<PageText | null> => {
  if (!textOracleEnabled() || doc.fileType !== 'pdf' || doc.fileSize > WRITER_MAX_BYTES) {
    return null;
  }
  const key = `${doc.id}:${pageIndex}`;
  const cached = pageCache.get(key);
  if (cached) {
    // Refresh LRU position.
    pageCache.delete(key);
    pageCache.set(key, cached);
    return cached;
  }

  try {
    const loaded = await loadDoc(doc);
    if (loaded.encrypted || pageIndex < 0 || pageIndex >= loaded.pageCount) return null;
    const pageBytes = await extractPageRange(loaded.base64, pageIndex, pageIndex + 1);
    const pageBase64 = uint8ToBase64(pageBytes);
    const page = await extractPageText(pageBase64, 0);
    pageCache.set(key, page);
    while (pageCache.size > PAGE_CACHE_MAX) {
      const oldest = pageCache.keys().next().value;
      if (oldest === undefined) break;
      pageCache.delete(oldest);
    }
    return page;
  } catch (e) {
    // Oracle failures degrade to "no geometry" — the callers' pre-oracle
    // behaviour. Only genuinely unexpected errors would be worth surfacing,
    // and none of these are.
    if (e instanceof PdfOracleError) return null;
    return null;
  }
};

/** Drops everything cached for a document (bytes changed, doc closed). */
export const dropOracleCache = (docId?: string): void => {
  if (!docId) {
    pageCache.clear();
    docBytes = null;
    return;
  }
  for (const key of [...pageCache.keys()]) {
    if (key.startsWith(`${docId}:`)) pageCache.delete(key);
  }
  if (docBytes?.docId === docId) docBytes = null;
};

/** Chunked base64 encode — String.fromCharCode(...whole) overflows the arg
 *  limit on big pages, and Buffer does not exist in Hermes. */
const uint8ToBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  const CHUNK = 8192;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  // btoa exists in Hermes (RN >= 0.74).
  return globalThis.btoa(binary);
};
