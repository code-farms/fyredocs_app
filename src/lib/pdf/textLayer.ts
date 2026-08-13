/**
 * Whole-document text-layer extraction (Phase 9's last box). Loops pages
 * through the pdf.js oracle and joins with \f, so the output is drop-in
 * compatible with everything downstream — docSearch, read-aloud and the Text
 * tab all split on the same separator the OCR pipeline uses.
 *
 * This is what makes "Extract text" instant and offline for born-digital
 * PDFs. It deliberately does NOT replace the OCR path: scanned pages have no
 * text layer, and a predefined-CMap (CJK) document without bundled cmaps
 * decodes to garbage — both are detected and reported so the caller falls
 * back to the backend `ocr` job instead of storing junk.
 */

import type { LocalDocument } from '@/lib/library/types';
import { looksLikeGarbageText } from '@/lib/pdf/oracle/oracleMath';
import { oracleDocInfo, pageTextFor, textOracleEnabled } from '@/lib/pdf/oracle/pageText';

type ExtractDoc = Pick<LocalDocument, 'id' | 'filePath' | 'fileType' | 'fileSize'>;

export type TextLayerFailure = 'unavailable' | 'encrypted' | 'no-text-layer';

export type TextLayerResult =
  | { ok: true; text: string }
  | { ok: false, reason: TextLayerFailure };

/** Below this fraction of pages with real text, the document is treated as a
 *  scan and routed to OCR — a cover page with a title must not count as "has
 *  a text layer" for a 300-page scanned book. */
const MIN_TEXT_PAGE_FRACTION = 0.5;

export const textLayerAvailable = textOracleEnabled;

/**
 * Extracts every page's text layer. Yields between pages (the oracle is
 * async by nature, so the JS thread breathes without explicit scheduling).
 * `onProgress(done, total)` drives the panel's progress bar.
 */
export const extractDocumentText = async (
  doc: ExtractDoc,
  onProgress?: (done: number, total: number) => void,
  isCancelled?: () => boolean
): Promise<TextLayerResult> => {
  if (!textOracleEnabled()) return { ok: false, reason: 'unavailable' };
  const info = await oracleDocInfo(doc).catch(() => null);
  if (!info) return { ok: false, reason: 'unavailable' };
  if (info.encrypted) return { ok: false, reason: 'encrypted' };

  const pages: string[] = [];
  let textPages = 0;
  for (let i = 0; i < info.pageCount; i += 1) {
    if (isCancelled?.()) return { ok: false, reason: 'unavailable' };
    const page = await pageTextFor(doc, i);
    const pageText = page?.text.trim() ?? '';
    if (pageText.length > 0 && !looksLikeGarbageText(pageText)) {
      pages.push(page!.text);
      textPages += 1;
    } else {
      // Keep the page slot so \f-indexed page mapping never shifts.
      pages.push('');
    }
    onProgress?.(i + 1, info.pageCount);
  }

  if (textPages === 0 || textPages / info.pageCount < MIN_TEXT_PAGE_FRACTION) {
    // A scan, or a CMap-degraded document: OCR will do better than this.
    return { ok: false, reason: 'no-text-layer' };
  }
  return { ok: true, text: pages.join('\f') };
};
