/**
 * Runs AI extraction for a library document or a fresh scan (Phase 23 §3)
 * and stores the result locally. IO glue over pure pieces: stored text
 * (text layer/OCR) + up to one page image → POST /api/ai/extract →
 * validated Extraction → document_extractions.
 *
 * Image input is best-effort: no raster module, an encrypted PDF, or an
 * encode failure just means text-only extraction — never a failed run.
 * A document with neither text nor an image is refused up front.
 */

import { postExtract } from '@/api/aiApi';
import { AI_MAX_PAGES } from '@/lib/budgets';
import { getDocumentText, getExtractionRow, upsertExtractionRow } from '@/lib/library/store';
import { toAbsoluteUri } from '@/lib/library/files';
import type { LocalDocument } from '@/lib/library/types';
import { imageDataUrlForAi, AI_IMAGE_MAX_EDGE } from '@/lib/pdf/imageInput';
import { pdfRasterAvailable, releasePage, renderPdfPage } from '@/lib/pdf/raster';

import { decodeExtraction, decodeExtractionBlob, encodeExtractionBlob, type Extraction } from './extraction';
import { selectPages } from './request';
import { pushExtractionIfSynced } from '@/lib/backup';

const IMAGE_TYPES = new Set(['jpg', 'jpeg', 'png', 'webp']);

export class ExtractionError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

/** A page as a downscaled AI image, or null when this document can't provide
 *  one (no raster module, unreadable page). Image documents have one page. */
export const pageImageForAi = async (
  doc: Pick<LocalDocument, 'fileType' | 'filePath'>,
  pageIndex = 0,
): Promise<string | null> => {
  try {
    const uri = toAbsoluteUri(doc.filePath);
    if (IMAGE_TYPES.has(doc.fileType)) return pageIndex === 0 ? await imageDataUrlForAi(uri) : null;
    if (doc.fileType === 'pdf' && pdfRasterAvailable) {
      const page = await renderPdfPage(uri, pageIndex, AI_IMAGE_MAX_EDGE);
      try {
        return await imageDataUrlForAi(page.uri, page.width, page.height);
      } finally {
        void releasePage(page.uri);
      }
    }
  } catch {
    // Text-only extraction is the honest degrade.
  }
  return null;
};

/** Sends text + images, validates the reply. */
export const requestExtraction = async (text: string | null, images: string[]): Promise<Extraction> => {
  const pages = text ? selectPages(text, [...Array(AI_MAX_PAGES).keys()]) : [];
  if (pages.length === 0 && images.length === 0) {
    throw new ExtractionError('AI_NO_INPUT', 'Extract the text first, or open a document with pages to read.');
  }
  const result = decodeExtraction(await postExtract({ pages, images }));
  if (!result) throw new ExtractionError('AI_UNAVAILABLE', 'The AI service returned an unreadable answer.');
  return result;
};

export const saveExtraction = async (docId: string, e: Extraction): Promise<void> => {
  await upsertExtractionRow(docId, e.docType, encodeExtractionBlob(e));
  // Already backed up → keep the server copy current (web expense CSV). Fire-
  // and-forget: the local save is what the caller waits for.
  void pushExtractionIfSynced(docId);
};

export const loadExtraction = async (docId: string): Promise<{ extraction: Extraction; extractedAt: number } | null> => {
  const row = await getExtractionRow(docId);
  const extraction = row ? decodeExtractionBlob(row.data) : null;
  return extraction && row ? { extraction, extractedAt: row.extractedAt } : null;
};

/** Extract and store for a library document. */
export const extractDocument = async (doc: LocalDocument): Promise<Extraction> => {
  const [text, image] = await Promise.all([getDocumentText(doc.id), pageImageForAi(doc, 0)]);
  const result = await requestExtraction(text?.content ?? null, image ? [image] : []);
  await saveExtraction(doc.id, result);
  return result;
};

/** Extract from a just-finished scan (before it is a library document):
 *  the job's OCR text plus the first captured page. */
export const extractScan = async (
  ocrText: string | undefined,
  firstPage: { uri: string; width?: number; height?: number } | undefined,
): Promise<Extraction> => {
  let image: string | null = null;
  if (firstPage) {
    try {
      image = await imageDataUrlForAi(firstPage.uri, firstPage.width, firstPage.height);
    } catch {
      image = null;
    }
  }
  return requestExtraction(ocrText ?? null, image ? [image] : []);
};
