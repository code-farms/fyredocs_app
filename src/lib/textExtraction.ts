/**
 * Chunked, cancellable, resumable text extraction (Phase 17). Large PDFs
 * used to run as ONE whole-document OCR job — minutes of silent waiting,
 * all-or-nothing. Now docs over the budget threshold split into page-range
 * chunks on-device (pdf-lib), each chunk runs its own `ocr` job, and the
 * accumulated text persists after every chunk, so search/read-aloud work on
 * extracted-so-far pages and a cancelled or killed session resumes where it
 * stopped.
 *
 * Page alignment is the contract: the backend joins per-page text with \f
 * (optimize-pdf ocr_text_test.go pins it), `document_text` stores \f per
 * page, and docSearch/read-aloud index by page. `applyChunkResult` therefore
 * pads/truncates each chunk to EXACTLY its page count of segments — a chunk
 * that comes back short must not shift every later page.
 *
 * "Background" is honest, not literal: this runtime has no background
 * execution (the useAutoBackup note) — chunks run sequentially off the
 * render path while the app is foregrounded; the progress record is what
 * survives everything else.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

/** Pages per chunk. Small enough that one chunk's upload+OCR feels
 *  responsive; large enough that a 1000-page doc is 40 jobs, not 200. */
export const CHUNK_SIZE = 25;

const KEY_PREFIX = 'fyredocs.extraction.v1.';

export interface ChunkRange {
  /** 0-indexed, inclusive. */
  start: number;
  /** Exclusive. */
  end: number;
}

export interface ExtractionRecord {
  docId: string;
  /** Guards resume against a replaced file (edits mint new docs, but the
   *  same id could theoretically be re-written by a cloud refresh). */
  fileSize: number;
  pageCount: number;
  chunkSize: number;
  /** Index into chunkRanges(pageCount, chunkSize) of the NEXT chunk to run. */
  nextChunk: number;
  /** Page-aligned text segments accumulated so far (one per page). */
  segments: string[];
}

export const chunkRanges = (pageCount: number, chunkSize = CHUNK_SIZE): ChunkRange[] => {
  const out: ChunkRange[] = [];
  for (let start = 0; start < pageCount; start += chunkSize) {
    out.push({ start, end: Math.min(start + chunkSize, pageCount) });
  }
  return out;
};

export const newRecord = (
  docId: string,
  fileSize: number,
  pageCount: number,
  chunkSize = CHUNK_SIZE
): ExtractionRecord => ({ docId, fileSize, pageCount, chunkSize, nextChunk: 0, segments: [] });

/**
 * Folds one chunk's OCR text into the record. The chunk contributes exactly
 * (end − start) \f-separated segments: short results pad with '' (page
 * alignment beats completeness), long results truncate.
 */
export const applyChunkResult = (record: ExtractionRecord, chunkText: string): ExtractionRecord => {
  const ranges = chunkRanges(record.pageCount, record.chunkSize);
  const range = ranges[record.nextChunk];
  if (!range) return record;
  const expected = range.end - range.start;
  const segments = chunkText.split('\f').slice(0, expected);
  while (segments.length < expected) segments.push('');
  return {
    ...record,
    nextChunk: record.nextChunk + 1,
    segments: [...record.segments, ...segments],
  };
};

/** The document text so far — \f per page, absolute page alignment. */
export const assembleText = (record: ExtractionRecord): string => record.segments.join('\f');

export const isComplete = (record: ExtractionRecord): boolean =>
  record.nextChunk >= chunkRanges(record.pageCount, record.chunkSize).length;

/** First page (0-indexed) of the next chunk — the "page N of M" resume UI. */
export const nextPageOf = (record: ExtractionRecord): number =>
  chunkRanges(record.pageCount, record.chunkSize)[record.nextChunk]?.start ?? record.pageCount;

const isRecord = (v: unknown): v is ExtractionRecord => {
  const r = v as ExtractionRecord;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof r.docId === 'string' &&
    Number.isFinite(r.fileSize) &&
    Number.isInteger(r.pageCount) &&
    r.pageCount > 0 &&
    Number.isInteger(r.chunkSize) &&
    r.chunkSize > 0 &&
    Number.isInteger(r.nextChunk) &&
    r.nextChunk >= 0 &&
    Array.isArray(r.segments) &&
    r.segments.every((s) => typeof s === 'string')
  );
};

export const loadExtractionRecord = async (docId: string): Promise<ExtractionRecord | null> => {
  try {
    const raw = await AsyncStorage.getItem(KEY_PREFIX + docId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

export const saveExtractionRecord = async (record: ExtractionRecord): Promise<void> => {
  await AsyncStorage.setItem(KEY_PREFIX + record.docId, JSON.stringify(record)).catch(() => {});
};

export const clearExtractionRecord = async (docId: string): Promise<void> => {
  await AsyncStorage.removeItem(KEY_PREFIX + docId).catch(() => {});
};
