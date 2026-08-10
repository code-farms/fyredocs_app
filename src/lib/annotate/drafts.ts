/**
 * Annotation-draft persistence glue (Phase 15) — the typed layer between
 * the annotate session and the blob-level `document_annotations` rows in
 * the library store. Corrupt rows are skipped, never fatal: a bad blob
 * degrades to "no annotations on that page".
 */

import { parsePage, serializePage } from '@/lib/annotate/annotationsJson';
import type { Annotation } from '@/lib/annotate/model';
import * as store from '@/lib/library/store';

/** All draft pages for a document (corrupt rows skipped). */
export const loadDrafts = async (docId: string): Promise<Record<number, Annotation[]>> => {
  const out: Record<number, Annotation[]> = {};
  for (const row of await store.listAnnotationRows(docId)) {
    const list = parsePage(row.data);
    if (list && list.length > 0) out[row.page] = list;
  }
  return out;
};

/** Writes one page's draft; an empty list deletes the row. */
export const savePageDraft = async (
  docId: string,
  page: number,
  list: Annotation[]
): Promise<void> => {
  if (list.length === 0) {
    await store.deleteAnnotationRow(docId, page);
  } else {
    await store.upsertAnnotationRow(docId, page, serializePage(list));
  }
};

export const discardDrafts = (docId: string): Promise<void> =>
  store.deleteDocumentAnnotations(docId);
