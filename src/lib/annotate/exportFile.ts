/**
 * Annotation export as a shareable file (Phase 15's exporters, surfaced by
 * Phase 6). This used to live inline in the annotate editor and read the live
 * session, which made it unreachable from the library detail screen — the
 * Share & export sheet is exactly where "export annotations" belongs.
 *
 * The editor still calls `flushDrafts()` first and passes `session.annotations`
 * (it holds unpersisted edits); everywhere else, `collectAnnotationsForExport`
 * is authoritative.
 */

import { PDFDocument } from 'pdf-lib';

import { serializeDocument } from '@/lib/annotate/annotationsJson';
import { loadDrafts } from '@/lib/annotate/drafts';
import type { Annotation } from '@/lib/annotate/model';
import { pageGeometries } from '@/lib/annotate/pageSpace';
import { readAnnotationsFromPdf } from '@/lib/annotate/pdfAnnotsRead';
import { exportXfdf } from '@/lib/annotate/xfdf';
import { readBase64File, writeTempCacheFile } from '@/lib/library/files';
import type { LocalDocument } from '@/lib/library/types';
import { shareLocalFile } from '@/lib/download';
import { WRITER_MAX_BYTES } from '@/lib/pdf/writer';

type ExportDoc = Pick<LocalDocument, 'id' | 'name' | 'filePath' | 'fileType' | 'fileSize'>;

export type AnnotationExportFormat = 'xfdf' | 'json';

/**
 * Unsaved drafts first, else the annotations already written into the PDF —
 * the same order the annotate session hydrates in, so this exports what the
 * editor would show. Never throws: an unreadable PDF is "no annotations".
 */
export const collectAnnotationsForExport = async (
  doc: ExportDoc
): Promise<Record<number, Annotation[]>> => {
  const drafts = await loadDrafts(doc.id);
  if (Object.keys(drafts).length > 0) return drafts;
  if (doc.fileType !== 'pdf' || doc.fileSize > WRITER_MAX_BYTES) return {};
  try {
    // Same source as the editor (own marks only), so export → import can't
    // reintroduce copies of other apps' annotations.
    return await readAnnotationsFromPdf(await readBase64File(doc.filePath), { includeForeign: false });
  } catch {
    return {};
  }
};

/** True when there is anything worth exporting. */
export const hasAnnotations = (pages: Record<number, Annotation[]>): boolean =>
  Object.values(pages).some((list) => list.length > 0);

/**
 * Builds the payload and hands it to the share sheet. XFDF coordinates live in
 * PDF user space, so that format needs the document's page geometry; JSON is
 * our own model and round-trips back into the editor.
 */
export const exportAnnotationsFile = async (
  doc: ExportDoc,
  pages: Record<number, Annotation[]>,
  format: AnnotationExportFormat
): Promise<void> => {
  let payload: string;
  if (format === 'xfdf') {
    const pdfDoc = await PDFDocument.load(await readBase64File(doc.filePath), {
      ignoreEncryption: true,
      updateMetadata: false,
    });
    payload = exportXfdf(pages, pageGeometries(pdfDoc));
  } else {
    payload = serializeDocument(pages);
  }
  // Sanitized: document names are user input and can contain '/', which would
  // send the write into a non-existent cache subdirectory. The suffix keeps
  // matching cachePurge's /\.annotations\.(xfdf|json)$/ sweep pattern.
  const safe = doc.name.replace(/[^\w.\-]+/g, '_').slice(0, 60) || 'document';
  const uri = writeTempCacheFile(`${safe}.annotations.${format}`, payload);
  await shareLocalFile(uri);
};
