/**
 * Page-subset extraction for Phase 6's share/print-a-page-range — the
 * expo-touching half over the pure `src/lib/pdf/pageRange.ts`, the same split
 * (and the same folder) as docPermissions.ts.
 *
 * Output is a CACHE temp file, never a library document: a subset is a
 * throwaway you hand to the share sheet or the print dialog, and Files should
 * not fill up with extracts. That makes the filename load-bearing —
 * `cachePurge.ts` sweeps KNOWN patterns only, so `subsetCacheName`'s shape and
 * the `/^pages-\d{12,}-/` pattern there must stay in step (pinned by
 * cachePurge.test.ts, which imports this builder).
 *
 * Uses `applyPagePlan`, not `extractPageRange`: the latter is a contiguous
 * loop that cannot express "2,4,6-8", and it CLAMPS out-of-range bounds, which
 * would quietly undo the parser's deliberate reject-don't-clamp decision.
 */

import { readBase64File, writeTempCacheFile } from '@/lib/library/files';
import type { LocalDocument } from '@/lib/library/types';
import { getDocPermissions } from '@/lib/library/docPermissions';
import { formatPageRange, subsetPlan } from '@/lib/pdf/pageRange';
import { applyPagePlan, readPdfPageInfo, WRITER_MAX_BYTES } from '@/lib/pdf/writer';

type SubsetDoc = Pick<LocalDocument, 'id' | 'name' | 'filePath' | 'fileType' | 'fileSize'>;

export interface PageSubsetFile {
  uri: string;
  pageCount: number;
  /** Human range label ("1-3, 7") — also embedded in the filename. */
  label: string;
}

/**
 * `pages-<epochMs>-<sanitized name>.pdf`.
 *
 * The timestamp is not decoration: iOS's share sheet and expo-print read the
 * file ASYNCHRONOUSLY, after shareAsync/printAsync has already resolved, so
 * reusing a stable path on a second share can hand the OS truncated or stale
 * bytes. The sanitize pass matters just as much — document names are user
 * input and can contain '/', which would send the write into a non-existent
 * subdirectory of the cache.
 */
export const subsetCacheName = (docName: string, now: number): string => {
  const safe = docName.replace(/[^\w.\-]+/g, '_').slice(0, 60) || 'document';
  return `pages-${now}-${safe}.pdf`;
};

/** Builds the subset PDF and returns its cache uri. Throws with a
 *  user-showable message — callers toast it. */
export const buildPageSubsetFile = async (
  doc: SubsetDoc,
  indices: number[]
): Promise<PageSubsetFile> => {
  if (doc.fileType !== 'pdf') throw new Error('Page ranges are only available for PDFs.');
  if (indices.length === 0) throw new Error('Select at least one page.');
  if (doc.fileSize > WRITER_MAX_BYTES) {
    throw new Error('This PDF is too large to build a page range on-device.');
  }

  const base64 = await readBase64File(doc.filePath);
  // Re-validated here, not just in the sheet, so this helper is safe to call
  // from anywhere: bytes could have been replaced since the probe.
  const info = await readPdfPageInfo(base64);
  if (info.encrypted) {
    throw new Error('This PDF is password-protected — unlock it first.');
  }
  if (indices.some((i) => i >= info.pageCount)) {
    throw new Error(`This document has ${info.pageCount} pages.`);
  }

  const bytes = await applyPagePlan(base64, subsetPlan(info.pageCount, indices), info.sizes);
  const uri = writeTempCacheFile(subsetCacheName(doc.name, Date.now()), bytes);
  return { uri, pageCount: indices.length, label: formatPageRange(indices) };
};

/**
 * Advisory permission gate; null = allowed, else the string to toast. Phase
 * 16's posture: explain, never silently grey out a control.
 *
 * `assemble` is the right bit for extracting pages — PDF 32000-1 bit 11 is
 * literally "insert, rotate, or delete pages". `copy` is the extract-CONTENT
 * bit (already spoken for by "Share as images") and `modify` would over-block.
 * Belt-and-braces in practice: these bits only exist on encrypted PDFs and
 * buildPageSubsetFile refuses those outright — but getDocPermissions is cached
 * and fail-open, so the check is free.
 */
export const pageExportBlockReason = async (
  doc: SubsetDoc,
  mode: 'share' | 'print'
): Promise<string | null> => {
  const perms = await getDocPermissions(doc);
  if (!perms) return null;
  if (mode === 'print' && !perms.print) {
    return "Printing is restricted by this document's permissions.";
  }
  if (mode === 'share' && !perms.assemble) {
    return "Extracting pages is restricted by this document's permissions.";
  }
  return null;
};
