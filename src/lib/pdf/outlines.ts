/**
 * PDF /Outlines (table of contents) parser (Phase 12) — pdf-lib is pure JS,
 * pulled forward from the Phase 14 plan at zero native cost. Walks the
 * outline First/Next chains (children flattened with depth) and resolves
 * each destination's page reference against the document's page order.
 * Outlines are a bonus: every failure path returns [] — a malformed TOC must
 * never break the viewer.
 */

import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef } from 'pdf-lib';

import { readBase64File } from '@/lib/library/files';
import type { LocalDocument } from '@/lib/library/types';

export interface OutlineEntry {
  title: string;
  /** 0-indexed page. */
  page: number;
  depth: number;
}

/** Size gate for on-device parsing — PDFDocument.load reads the whole file. */
export const OUTLINE_MAX_BYTES = 25 * 1024 * 1024;

const destPageRef = (dict: PDFDict): PDFRef | null => {
  // Direct /Dest [pageRef ...] or /A << /S /GoTo /D [pageRef ...] >>.
  let dest = dict.get(PDFName.of('Dest'));
  if (!dest) {
    const action = dict.get(PDFName.of('A'));
    if (action instanceof PDFDict) dest = action.get(PDFName.of('D'));
  }
  if (dest instanceof PDFArray && dest.size() > 0) {
    const first = dest.get(0);
    if (first instanceof PDFRef) return first;
  }
  return null;
};

export const parsePdfOutlines = async (bytes: Uint8Array | string): Promise<OutlineEntry[]> => {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const pageIndexByRef = new Map<string, number>();
    doc.getPages().forEach((page, i) => pageIndexByRef.set(page.ref.toString(), i));

    const outlinesRef = doc.catalog.get(PDFName.of('Outlines'));
    const outlines = doc.context.lookupMaybe(outlinesRef, PDFDict);
    if (!outlines) return [];

    const entries: OutlineEntry[] = [];
    const walk = (firstRef: unknown, depth: number, budget: { n: number }) => {
      let cursor = firstRef;
      while (cursor && budget.n > 0) {
        const node = doc.context.lookupMaybe(cursor as PDFRef, PDFDict);
        if (!node) return;
        budget.n -= 1;
        const rawTitle = node.get(PDFName.of('Title'));
        const title = rawTitle && 'decodeText' in rawTitle ? (rawTitle as { decodeText: () => string }).decodeText() : '';
        const pageRef = destPageRef(node);
        const page = pageRef ? pageIndexByRef.get(pageRef.toString()) : undefined;
        if (title && page !== undefined) {
          entries.push({ title, page, depth });
        }
        // Children first (document order), capped at 2 levels deep.
        const first = node.get(PDFName.of('First'));
        if (first && depth < 1) walk(first, depth + 1, budget);
        cursor = node.get(PDFName.of('Next'));
      }
    };
    // Budget bounds malformed circular chains.
    walk(outlines.get(PDFName.of('First')), 0, { n: 500 });
    return entries;
  } catch {
    return [];
  }
};

const outlineCache = new Map<string, OutlineEntry[]>();

/**
 * Outlines for a library document — size-gated and cached per docId. Returns
 * [] for non-PDFs, oversized files (`tooLarge` distinguishes that for the
 * sheet's caption), and parse failures.
 */
export const loadOutlinesForDoc = async (
  doc: LocalDocument
): Promise<{ entries: OutlineEntry[]; tooLarge: boolean }> => {
  if (doc.fileType !== 'pdf') return { entries: [], tooLarge: false };
  if (doc.fileSize > OUTLINE_MAX_BYTES) return { entries: [], tooLarge: true };
  const cached = outlineCache.get(doc.id);
  if (cached) return { entries: cached, tooLarge: false };
  try {
    // pdf-lib accepts base64 input directly — no byte-array decode needed.
    const base64 = await readBase64File(doc.filePath);
    const entries = await parsePdfOutlines(base64);
    outlineCache.set(doc.id, entries);
    return { entries, tooLarge: false };
  } catch {
    return { entries: [], tooLarge: false };
  }
};
