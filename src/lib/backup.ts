/**
 * Cloud backup core (Phase 9). Hook-free by design — screens and the
 * auto-backup runner inject useFileUpload's uploadAll, everything else is
 * plain async. The flow per document:
 *
 *   bytes:  presigned upload → POST /api/backup (durable backups/ key)
 *   row:    POST /api/documents {storagePath: key}
 *   link:   updateServerLink + markSynced locally
 *
 * Documents that already carry a serverId never re-upload — local bytes are
 * immutable after creation (edits make new documents), so the only thing
 * that can drift is the name, which syncs as a name-only PATCH (the one
 * server write the metadata-full-replace rule allows; see importers.ts).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import type { PickedFile } from '@/types';
import { registerBackup } from '@/api/backupApi';
import { ApiHttpError } from '@/api/client';
import { createDocument, saveDocumentExtraction, updateDocument } from '@/api/documentsApi';
import { decodeExtractionBlob, type Extraction } from '@/lib/ai/extraction';
import { simhash } from '@/lib/dedupe/simhash';
import { toAbsoluteUri } from '@/lib/library/files';
import * as store from '@/lib/library/store';
import type { LocalDocument } from '@/lib/library/types';

export type UploadFn = (files: PickedFile[]) => Promise<string[]>;

const LAST_BACKUP_KEY = 'fyredocs.backup.lastRunAt';
/** Per-run cap keeps a first big backup under the API rate limit and the
 *  foreground session short; the next run continues where this one stopped
 *  (pending selection is oldest-first). */
const MAX_PER_RUN = 25;

export interface BackupSummary {
  backedUp: number;
  failed: number;
  remaining: number;
}

export const getLastBackupAt = async (): Promise<number> => {
  try {
    return Number(await AsyncStorage.getItem(LAST_BACKUP_KEY)) || 0;
  } catch {
    return 0;
  }
};

const setLastBackupAt = (): Promise<void> =>
  AsyncStorage.setItem(LAST_BACKUP_KEY, String(Date.now())).catch(() => {});

/** The AI fields a backup carries so the web sees them (web roadmap D3):
 *  the saved extraction (type only for id_document — ID values never leave
 *  the device) and the text SimHash for cross-device duplicate matching. */
export interface AiBackupFields {
  docType?: string;
  extraction?: Extraction;
  simhash?: string;
}

/** PURE: stored extraction row + stored text → the fields to send. */
export const aiFieldsFor = (
  row: { docType: string; data: string } | null,
  text: string | null
): AiBackupFields => {
  const out: AiBackupFields = {};
  const extraction = row ? decodeExtractionBlob(row.data) : null;
  if (extraction) {
    out.docType = extraction.docType;
    if (extraction.docType !== 'id_document') out.extraction = extraction;
  }
  const fp = text ? simhash(text) : null;
  if (fp) out.simhash = fp;
  return out;
};

/** Never throws: a broken local row only means fewer fields are sent. */
const loadAiFields = async (docId: string): Promise<AiBackupFields> => {
  const [row, text] = await Promise.all([
    store.getExtractionRow(docId).catch(() => null),
    store.getDocumentText(docId).catch(() => null),
  ]);
  return aiFieldsFor(row, text?.content ?? null);
};

/** Updates an existing server twin's AI fields. Best-effort: a failure here
 *  must never fail the backup or the extraction that triggered it. */
const pushAiFields = async (serverId: string, fields: AiBackupFields, orgId?: string): Promise<void> => {
  try {
    if (fields.docType) await saveDocumentExtraction(serverId, fields.docType, fields.extraction, orgId);
    if (fields.simhash) await updateDocument(serverId, { simhash: fields.simhash }, orgId);
  } catch {
    // Next backup or extraction retries.
  }
};

/**
 * Sends a document's AI details to its server copy right after they change
 * (extraction writes deliberately don't mark the document for backup, so a
 * receipt detected after its first backup would otherwise never reach the
 * web expense CSV). No server copy yet → nothing to do; backup carries it.
 */
export const pushExtractionIfSynced = async (docId: string): Promise<void> => {
  try {
    const doc = await store.getDocument(docId);
    if (!doc?.serverId) return;
    await pushAiFields(doc.serverId, await loadAiFields(docId), doc.orgId);
  } catch {
    // Best-effort by contract.
  }
};

/** Backs up one document; returns its server id. Re-syncs the name (and the
 *  AI fields) when a server twin already exists. */
export const backupDocument = async (doc: LocalDocument, uploadAll: UploadFn): Promise<string> => {
  const ai = await loadAiFields(doc.id);
  if (doc.serverId) {
    await updateDocument(doc.serverId, { name: doc.name }, doc.orgId);
    await pushAiFields(doc.serverId, ai, doc.orgId);
    await store.markSynced(doc.id);
    return doc.serverId;
  }

  const picked: PickedFile = {
    uri: toAbsoluteUri(doc.filePath),
    name: `${doc.name}.${doc.fileType}`,
    size: doc.fileSize,
    mimeType: doc.mimeType ?? 'application/pdf',
  };
  const [uploadId] = await uploadAll([picked]);
  const backup = await registerBackup(uploadId, picked.name);
  const base = {
    name: doc.name,
    fileType: doc.fileType,
    mimeType: backup.contentType,
    fileSize: backup.fileSize,
    storagePath: backup.storageKey,
    status: 'ready' as const,
    metadata: { localId: doc.id, backedUpAt: new Date().toISOString() },
  };
  let serverDoc;
  try {
    serverDoc = await createDocument({ ...base, ...ai });
  } catch (err) {
    // The AI fields are a bonus: if the server rejects them (an oversized
    // extraction, an older server), the bytes must still get backed up.
    const hadAi = Object.keys(ai).length > 0;
    if (!(hadAi && err instanceof ApiHttpError && err.status === 400)) throw err;
    serverDoc = await createDocument(base);
  }
  await store.updateServerLink(doc.id, serverDoc.id);
  await store.markSynced(doc.id);
  return serverDoc.id;
};

/**
 * Backs up every pending document (capped per run), sequentially — a phone
 * radio does not benefit from parallel uploads. Per-document failures are
 * counted, never thrown: one bad file must not strand the rest.
 */
export const runBackup = async (
  uploadAll: UploadFn,
  onProgress?: (done: number, total: number) => void
): Promise<BackupSummary> => {
  const pending = await store.listPendingBackup(MAX_PER_RUN + 1);
  const batch = pending.slice(0, MAX_PER_RUN);
  let backedUp = 0;
  let failed = 0;
  for (let i = 0; i < batch.length; i += 1) {
    onProgress?.(i, batch.length);
    try {
      await backupDocument(batch[i], uploadAll);
      backedUp += 1;
    } catch {
      failed += 1;
    }
  }
  onProgress?.(batch.length, batch.length);
  await setLastBackupAt();
  return { backedUp, failed, remaining: pending.length > MAX_PER_RUN ? pending.length - MAX_PER_RUN : 0 };
};

/** Whether an auto backup is due for the given frequency. */
export const backupDue = (frequency: 'off' | 'daily' | 'weekly', lastRunAt: number): boolean => {
  if (frequency === 'off') return false;
  const interval = frequency === 'daily' ? 24 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000;
  return Date.now() - lastRunAt > interval;
};
