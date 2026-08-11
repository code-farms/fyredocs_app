/**
 * Cached per-document permission probe (Phase 16) — the expo-touching half
 * over src/lib/pdf/permissions.ts. FAIL-OPEN by contract: a probe failure,
 * an oversized file, or a non-PDF resolves null ("no restrictions") — a
 * broken probe must never lock a user out of printing their own file.
 */

import { readBase64File } from '@/lib/library/files';
import type { LocalDocument } from '@/lib/library/types';
import { readPdfPermissions, type PdfPermissions } from '@/lib/pdf/permissions';
import { WRITER_MAX_BYTES } from '@/lib/pdf/writer';

type ProbeDoc = Pick<LocalDocument, 'id' | 'filePath' | 'fileType' | 'fileSize'>;

// Document bytes are immutable — every edit mints a new document — so the
// cache never invalidates.
const cache = new Map<string, Promise<PdfPermissions | null>>();

export const getDocPermissions = (doc: ProbeDoc): Promise<PdfPermissions | null> => {
  if (doc.fileType !== 'pdf' || doc.fileSize > WRITER_MAX_BYTES) {
    return Promise.resolve(null);
  }
  const cached = cache.get(doc.id);
  if (cached) return cached;
  const probe = (async () => {
    try {
      return await readPdfPermissions(await readBase64File(doc.filePath));
    } catch {
      return null;
    }
  })();
  cache.set(doc.id, probe);
  return probe;
};
