/**
 * Bridges between the outside world (job pipeline, cloud library) and the
 * local store. These are the ONLY entry points that create library bytes.
 *
 * NOTE: `saveScanToLibrary` replaced the old find-the-server-doc-then-
 * navigate flow — the local write is now primary and instant; the server
 * link is a background nicety.
 */

import { findDocumentByJob, updateDocument as updateServerDocument, type ApiDocument } from '@/api/documentsApi';
import type { JobResult } from '@/types';

import { copyIntoLibrary, docRelPath, downloadToLibrary, writeBytesFile, writeTextFile } from './files';
import { fileKindFromName, newId, stripExtension } from './ids';
import * as store from './store';
import type { DocumentSource, LocalDocument } from './types';

/**
 * Saves any finished job's output file to the device. Bytes land in the
 * library dir BEFORE the row is inserted — on any failure the store is
 * untouched and the caller can retry (the job download URL stays valid
 * until result.expiresAt). File type/mime derive from the result's name
 * (converts produce docx/zip/txt/… — all are legal library rows).
 */
export const saveJobResultToLibrary = async (
  result: JobResult,
  docName: string,
  opts: { source: DocumentSource; jobId: string; orgId?: string }
): Promise<LocalDocument> => {
  const id = newId();
  const { fileType, mimeType } = fileKindFromName(result.fileName);
  const relPath = docRelPath(id, fileType);
  const size = await downloadToLibrary(result.downloadUrl, relPath);
  return store.createDocument({
    id,
    name: docName.trim() || stripExtension(result.fileName),
    fileType,
    mimeType,
    fileSize: size || result.fileSize || 0,
    filePath: relPath,
    source: opts.source,
    jobId: opts.jobId,
    orgId: opts.orgId,
  });
};

/** Scan-flow wrapper — kept so review.tsx/useLibrary read naturally. */
export const saveScanToLibrary = (
  result: JobResult,
  docName: string,
  opts: { jobId: string; orgId?: string }
): Promise<LocalDocument> => saveJobResultToLibrary(result, docName, { ...opts, source: 'scan' });

/**
 * On-device TXT export (Phase 5): writes extracted text as a .txt library
 * document. No job behind it — source 'tool' with a null jobId marks "made
 * by the app from existing content".
 */
export const saveTextToLibrary = async (docName: string, text: string): Promise<LocalDocument> => {
  const id = newId();
  const relPath = docRelPath(id, 'txt');
  const size = writeTextFile(relPath, text);
  return store.createDocument({
    id,
    name: docName.trim() || 'Extracted text',
    fileType: 'txt',
    mimeType: 'text/plain',
    fileSize: size,
    filePath: relPath,
    source: 'tool',
  });
};

/**
 * On-device PDF output (Phase 14): page edits and offline image-to-pdf.
 * Same contract as saveTextToLibrary — bytes land before the row inserts,
 * source 'tool' with a null jobId marks "made by the app from existing
 * content". The fresh row's page_count is NULL, so setPageCount's
 * only-when-NULL guard always applies here.
 */
export const savePdfToLibrary = async (
  docName: string,
  bytes: Uint8Array,
  opts?: { pageCount?: number }
): Promise<LocalDocument> => {
  const id = newId();
  const relPath = docRelPath(id, 'pdf');
  const size = writeBytesFile(relPath, bytes);
  const doc = await store.createDocument({
    id,
    name: docName.trim() || 'Document',
    fileType: 'pdf',
    mimeType: 'application/pdf',
    fileSize: size || bytes.byteLength,
    filePath: relPath,
    source: 'tool',
  });
  if (opts?.pageCount) await store.setPageCount(id, opts.pageCount);
  return doc;
};

/**
 * Imports picked files into the library (Phase 9 — the system document
 * picker browses every installed file provider: iCloud Drive, Google Drive,
 * Dropbox, OneDrive, Box). Bytes copy in before rows insert, per the store's
 * write ordering; per-file failures are skipped so one bad pick doesn't
 * strand the rest. Returns the created documents.
 */
export const importPickedFiles = async (
  files: { uri: string; name: string; size: number; mimeType?: string }[]
): Promise<LocalDocument[]> => {
  const created: LocalDocument[] = [];
  for (const file of files) {
    try {
      const id = newId();
      const { fileType, mimeType } = fileKindFromName(file.name);
      const relPath = docRelPath(id, fileType);
      const size = await copyIntoLibrary(file.uri, relPath);
      created.push(
        await store.createDocument({
          id,
          name: stripExtension(file.name) || 'Imported file',
          fileType,
          mimeType: file.mimeType ?? mimeType,
          fileSize: size || file.size,
          filePath: relPath,
          source: 'import',
        })
      );
    } catch {
      // Skip this file; the caller reports the aggregate.
    }
  }
  return created;
};

/**
 * "Download to device" for a cloud document. Upserts on serverId: a repeat
 * import refreshes the bytes in place and PRESERVES local organization
 * state (folder, tags, flags) — local is the source of truth for those.
 */
export const importCloudDocument = async (
  doc: ApiDocument,
  downloadUrl: string,
  orgId?: string
): Promise<LocalDocument> => {
  const existing = await store.findByServerId(doc.id);
  const fileType = doc.fileType || 'pdf';

  if (existing) {
    const size = await downloadToLibrary(downloadUrl, existing.filePath);
    await store.replaceDocumentBytes(existing.id, {
      fileSize: size || doc.fileSize,
      mimeType: doc.mimeType,
    });
    return (await store.getDocument(existing.id)) as LocalDocument;
  }

  const id = newId();
  const relPath = docRelPath(id, fileType);
  const size = await downloadToLibrary(downloadUrl, relPath);
  const jobId = typeof doc.metadata?.jobId === 'string' ? doc.metadata.jobId : undefined;
  return store.createDocument({
    id,
    name: doc.name,
    fileType,
    mimeType: doc.mimeType,
    fileSize: size || doc.fileSize,
    filePath: relPath,
    source: 'cloud-download',
    serverId: doc.id,
    jobId,
    orgId,
  });
};

/**
 * Background link between a just-saved local scan and the server document
 * that materializes asynchronously from the same job (NATS consumer).
 * Fire-and-forget: failures are silent — the local save already succeeded,
 * and the server copy exists regardless.
 */
export const linkServerDocument = async (
  localId: string,
  jobId: string,
  docName: string,
  orgId?: string
): Promise<void> => {
  try {
    const serverDoc = await findDocumentByJob(jobId, orgId);
    if (!serverDoc) return;
    await store.updateServerLink(localId, serverDoc.id);
    const name = docName.trim();
    if (name && name !== serverDoc.name) {
      // Name-only PATCH — never touch server metadata: the backend replaces
      // the whole jsonb blob and would destroy jobId/toolType (downloads).
      await updateServerDocument(serverDoc.id, { name }, orgId);
    }
  } catch {
    // Best-effort by contract.
  }
};
