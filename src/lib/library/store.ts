/**
 * The local library store — typed API over queryBuilder (pure SQL) + db
 * (SQLite adapter) + files (bytes). This is the SOURCE OF TRUTH for all
 * organization state; nothing here talks to the network.
 *
 * Write ordering ("DB is truth"): creates land bytes BEFORE inserting the
 * row; purges delete the row BEFORE the file. Rows therefore never point at
 * missing bytes; the worst crash outcome is an orphan file, which
 * sweepOrphans reclaims.
 */

import { getDb, ready } from './db';
import {
  copyWithinLibrary,
  deleteLibraryFile,
  docRelPath,
  fileMd5,
  sweepOrphans,
} from './files';
import { isNearDuplicate, simhash } from '@/lib/dedupe/simhash';
import { duplicateName, newId } from './ids';
import { getPreferences } from '@/lib/preferences';
import {
  buildFolderSubtree,
  buildListDocuments,
  buildPendingBackup,
  buildRecentDocuments,
  buildTextSearch,
  hiddenExclusion,
  buildUpdateDocument,
  ftsMatchExpr,
  wouldCreateCycle,
  buildInsertActivity,
  buildActivityFeed,
  buildDocActivity,
  buildPurgeActivityForDoc,
  buildPruneActivityByAge,
  buildPruneActivityByCount,
  buildEnqueueOutbox,
  buildListDueOutbox,
  buildDeleteOutbox,
  buildOutboxFailure,
  buildPruneOutbox,
} from './queryBuilder';
import { getFlags } from '@/lib/flags';
import {
  buildMetadata,
  getSessionId as getActivitySessionId,
  nextAttemptAt,
  OUTBOX_MAX_ATTEMPTS,
  OUTBOX_FAILED_RETENTION_MS,
} from '@/lib/activity/engine';
import {
  rowToDocument,
  rowToBookmark,
  rowToDocumentText,
  rowToFolder,
  rowToTag,
  type DocumentRow,
  type DocumentTextSource,
  type Bookmark,
  type BookmarkRow,
  type DocumentText,
  type DocumentTextRow,
  type FolderRow,
  type LibraryQuery,
  type LibraryStats,
  type LocalDocument,
  type LocalDocumentPatch,
  type LocalFolder,
  type LocalTag,
  type TagRow,
  type ActivityEntry,
  type ActivityRow,
  type OutboxRow,
  rowToActivityEntry,
} from './types';

// ─── Documents ───────────────────────────────────────────────────────────────

export const listDocuments = async (query: LibraryQuery = {}): Promise<LocalDocument[]> => {
  await ready();
  const { sql, params } = buildListDocuments(query);
  const rows = await getDb().getAllAsync<DocumentRow>(sql, params);
  return rows.map(rowToDocument);
};

export const listRecentDocuments = async (limit: number): Promise<LocalDocument[]> => {
  await ready();
  const { sql, params } = buildRecentDocuments(limit);
  const rows = await getDb().getAllAsync<DocumentRow>(sql, params);
  return rows.map(rowToDocument);
};

export const getDocument = async (id: string): Promise<LocalDocument | null> => {
  await ready();
  const row = await getDb().getFirstAsync<DocumentRow>('SELECT * FROM documents WHERE id = ?', [id]);
  return row ? rowToDocument(row) : null;
};

export interface CreateLocalDocumentInput {
  id: string;
  name: string;
  fileType: string;
  mimeType?: string;
  fileSize: number;
  /** Relative path — the caller has already landed the bytes there. */
  filePath: string;
  source: LocalDocument['source'];
  serverId?: string;
  jobId?: string;
  orgId?: string;
  folderId?: string | null;
}

export const createDocument = async (input: CreateLocalDocumentInput): Promise<LocalDocument> => {
  await ready();
  const now = Date.now();
  await getDb().runAsync(
    `INSERT INTO documents (id, name, file_type, mime_type, file_size, file_path, server_id, job_id, org_id, source, folder_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.id,
      input.name,
      input.fileType,
      input.mimeType ?? null,
      input.fileSize,
      input.filePath,
      input.serverId ?? null,
      input.jobId ?? null,
      input.orgId ?? null,
      input.source,
      input.folderId ?? null,
      now,
      now,
    ]
  );
  // Exact-duplicate key, hashed natively from the bytes that just landed.
  // Best-effort: NULL is filled later by the deferred backfill.
  const md5 = fileMd5(input.filePath);
  if (md5) await getDb().runAsync('UPDATE documents SET content_md5 = ? WHERE id = ?', [md5, input.id]);
  void recordActivity({
    eventType: 'document.imported',
    docId: input.id,
    metadata: { fileSize: input.fileSize, source: input.source },
  });
  return (await getDocument(input.id)) as LocalDocument;
};

export const updateDocument = async (id: string, patch: LocalDocumentPatch): Promise<void> => {
  await ready();
  const built = buildUpdateDocument(id, patch, Date.now());
  if (built) await getDb().runAsync(built.sql, built.params);
  // Activity derives from the patch shape, not a caller-passed label, so
  // every entry point (list row menu, detail sheet, future callers) records
  // identically. The new name itself is NOT stored — titles join at render.
  if (patch.name !== undefined) void recordActivity({ eventType: 'document.renamed', docId: id });
  if (patch.folderId !== undefined) void recordActivity({ eventType: 'document.moved', docId: id });
  if (patch.favorite !== undefined) {
    void recordActivity({
      eventType: patch.favorite ? 'document.favorited' : 'document.unfavorited',
      docId: id,
    });
  }
};

/** Records that the document's bytes/metadata were refreshed from the cloud. */
export const replaceDocumentBytes = async (
  id: string,
  fields: { fileSize: number; mimeType?: string }
): Promise<void> => {
  await ready();
  await getDb().runAsync('UPDATE documents SET file_size = ?, mime_type = ?, updated_at = ? WHERE id = ?', [
    fields.fileSize,
    fields.mimeType ?? null,
    Date.now(),
    id,
  ]);
};

/** Links a local row to its server twin (background, after save). */
export const updateServerLink = async (id: string, serverId: string): Promise<void> => {
  await ready();
  await getDb().runAsync('UPDATE documents SET server_id = ? WHERE id = ?', [serverId, id]);
};

// Renderer-derived metadata (on-device PDF raster). Neither bumps updated_at:
// these are cosmetic/derived fields, and a bump would re-dirty the row for
// backup and churn the date sort.

export const setPageCount = async (id: string, pageCount: number): Promise<void> => {
  await ready();
  await getDb().runAsync('UPDATE documents SET page_count = ? WHERE id = ? AND page_count IS NULL', [
    pageCount,
    id,
  ]);
};

export const setThumbnail = async (id: string, relPath: string): Promise<void> => {
  await ready();
  await getDb().runAsync('UPDATE documents SET thumbnail_path = ? WHERE id = ?', [relPath, id]);
};

/** Marks a document as backed up (Phase 9). Deliberately does NOT bump
 *  updated_at — syncing must not churn the date sort or re-dirty the row. */
export const markSynced = async (id: string): Promise<void> => {
  await ready();
  await getDb().runAsync('UPDATE documents SET synced_at = ? WHERE id = ?', [Date.now(), id]);
};

/** Live documents awaiting backup, oldest first. */
export const listPendingBackup = async (limit = 25): Promise<LocalDocument[]> => {
  await ready();
  const { sql, params } = buildPendingBackup(limit);
  const rows = await getDb().getAllAsync<DocumentRow>(sql, params);
  return rows.map(rowToDocument);
};

export const findByServerId = async (serverId: string): Promise<LocalDocument | null> => {
  await ready();
  const row = await getDb().getFirstAsync<DocumentRow>('SELECT * FROM documents WHERE server_id = ?', [
    serverId,
  ]);
  return row ? rowToDocument(row) : null;
};

/**
 * Duplicates bytes + row + tag attachments. Organization flags (pin,
 * favorite, archive) and lastOpened deliberately reset; serverId/jobId are
 * NOT copied — a duplicate's provenance is purely local.
 */
export const duplicateDocument = async (id: string): Promise<LocalDocument | null> => {
  await ready();
  const source = await getDocument(id);
  if (!source) return null;

  const siblings = await getDb().getAllAsync<{ name: string }>(
    'SELECT name FROM documents WHERE trashed_at IS NULL AND (folder_id IS ? OR folder_id = ?)',
    [source.folderId, source.folderId]
  );
  const copyId = newId();
  const relPath = docRelPath(copyId, source.fileType);
  const size = await copyWithinLibrary(source.filePath, relPath);

  const now = Date.now();
  await getDb().runAsync(
    `INSERT INTO documents (id, name, file_type, mime_type, file_size, file_path, org_id, source, folder_id, created_at, updated_at, content_md5)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT content_md5 FROM documents WHERE id = ?))`,
    [
      copyId,
      duplicateName(source.name, siblings.map((s) => s.name)),
      source.fileType,
      source.mimeType ?? null,
      size || source.fileSize,
      relPath,
      source.orgId ?? null,
      source.source,
      source.folderId,
      now,
      now,
      id,
    ]
  );
  await getDb().runAsync(
    'INSERT INTO document_tags (document_id, tag_id) SELECT ?, tag_id FROM document_tags WHERE document_id = ?',
    [copyId, id]
  );
  const text = await getDocumentText(id);
  if (text) await setDocumentText(copyId, text.content, text.source, text.language);
  // Bookmarks copy row-by-row: the TEXT PK needs a fresh id per copy, so a
  // single INSERT…SELECT can't mint them.
  const bookmarks = await listBookmarks(id);
  for (const b of bookmarks) {
    await getDb().runAsync(
      'INSERT INTO document_bookmarks (id, doc_id, page, name, created_at) VALUES (?, ?, ?, ?, ?)',
      [newId(), copyId, b.page, b.name, b.createdAt]
    );
  }
  // Annotation drafts follow the copy (composite PK — no ids to mint).
  await getDb().runAsync(
    `INSERT INTO document_annotations (doc_id, page, data, updated_at)
     SELECT ?, page, data, ? FROM document_annotations WHERE doc_id = ?`,
    [copyId, now, id]
  );
  // So does the AI extraction — the copy has the same content.
  await getDb().runAsync(
    `INSERT INTO document_extractions (doc_id, doc_type, data, extracted_at)
     SELECT ?, doc_type, data, extracted_at FROM document_extractions WHERE doc_id = ?`,
    [copyId, id]
  );
  void recordActivity({ eventType: 'document.duplicated', docId: copyId });
  return getDocument(copyId);
};

export const trashDocument = async (id: string): Promise<void> => {
  await ready();
  await getDb().runAsync('UPDATE documents SET trashed_at = ?, updated_at = ? WHERE id = ?', [
    Date.now(),
    Date.now(),
    id,
  ]);
  void recordActivity({ eventType: 'document.trashed', docId: id });
};

export const restoreDocument = async (id: string): Promise<void> => {
  await ready();
  await getDb().runAsync('UPDATE documents SET trashed_at = NULL, updated_at = ? WHERE id = ?', [
    Date.now(),
    id,
  ]);
  void recordActivity({ eventType: 'document.restored', docId: id });
};

/** Permanent delete: row first (truth), then bytes + thumbnail. The FTS row
 *  is deleted explicitly — CASCADE covers document_text but never reaches the
 *  fts5 virtual table. */
export const purgeDocument = async (id: string): Promise<void> => {
  await ready();
  const doc = await getDocument(id);
  if (!doc) return;
  await getDb().runAsync('DELETE FROM document_text_fts WHERE doc_id = ?', [id]);
  await getDb().runAsync('DELETE FROM documents WHERE id = ?', [id]);
  // Its activity trail goes with it — a permanently deleted (possibly
  // hidden) document must not remain reconstructable from the feed.
  await purgeActivityForDoc(id);
  const secure = getPreferences().secureDelete;
  deleteLibraryFile(doc.filePath, { secure });
  if (doc.thumbnailPath) deleteLibraryFile(doc.thumbnailPath, { secure });
};

/** Local trash retention — the server has none, so the device enforces its own. */
export const purgeExpiredTrash = async (days: number): Promise<number> => {
  await ready();
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const rows = await getDb().getAllAsync<{ id: string }>(
    'SELECT id FROM documents WHERE trashed_at IS NOT NULL AND trashed_at < ?',
    [cutoff]
  );
  for (const row of rows) {
    await purgeDocument(row.id);
  }
  if (rows.length > 0 && getPreferences().secureDelete) {
    // Deleted rows (incl. OCR text) linger in the WAL until checkpointed —
    // truncate it after a secure-delete sweep so the journal forgets too.
    await getDb()
      .execAsync('PRAGMA wal_checkpoint(TRUNCATE);')
      .catch(() => {});
  }
  return rows.length;
};

// ─── Document text (OCR) ─────────────────────────────────────────────────────
// The FTS row shadows document_text and is synced here, in the same
// transaction — schema.ts explains why there are no triggers.

export const getDocumentText = async (id: string): Promise<DocumentText | null> => {
  await ready();
  const row = await getDb().getFirstAsync<DocumentTextRow>(
    'SELECT * FROM document_text WHERE doc_id = ?',
    [id]
  );
  return row ? rowToDocumentText(row) : null;
};

export const setDocumentText = async (
  docId: string,
  content: string,
  source: DocumentTextSource,
  language?: string
): Promise<void> => {
  await ready();
  await getDb().withExclusiveTransactionAsync(async (tx) => {
    await tx.runAsync(
      `INSERT INTO document_text (doc_id, content, source, language, updated_at, simhash)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(doc_id) DO UPDATE SET content = excluded.content,
         source = excluded.source, language = excluded.language,
         updated_at = excluded.updated_at, simhash = excluded.simhash`,
      // '' = "too short to fingerprint" (NULL would mean "not computed" and be
      // re-selected by the backfill on every boot).
      [docId, content, source, language ?? null, Date.now(), simhash(content) ?? '']
    );
    await tx.runAsync('DELETE FROM document_text_fts WHERE doc_id = ?', [docId]);
    await tx.runAsync('INSERT INTO document_text_fts (doc_id, content) VALUES (?, ?)', [
      docId,
      content,
    ]);
  });
  // Manual text edits are not an extraction event; only ocr/text-layer count.
  // Only source/language reach the row — never the content.
  if (source !== 'edited') {
    void recordActivity({
      eventType: 'ocr.completed',
      docId,
      metadata: { source, ...(language ? { language } : {}) },
    });
  }
};

export const deleteDocumentText = async (docId: string): Promise<void> => {
  await ready();
  await getDb().withExclusiveTransactionAsync(async (tx) => {
    await tx.runAsync('DELETE FROM document_text WHERE doc_id = ?', [docId]);
    await tx.runAsync('DELETE FROM document_text_fts WHERE doc_id = ?', [docId]);
  });
};

/** Full-text search over extracted text; best match first, with a snippet. */
export const searchDocumentText = async (
  q: string,
  limit = 20
): Promise<{ doc: LocalDocument; snippet: string }[]> => {
  await ready();
  const match = ftsMatchExpr(q);
  if (!match) return [];
  const { sql, params } = buildTextSearch(match, limit);
  const rows = await getDb().getAllAsync<DocumentRow & { snippet: string }>(sql, params);
  return rows.map((r) => ({ doc: rowToDocument(r), snippet: r.snippet }));
};

// ─── Reading state + bookmarks (Phase 12) ───────────────────────────────────

/** Persists the reading position. Deliberately no updated_at bump — reading
 *  must not re-dirty backup (synced_at compare) or churn the date sort. */
export const setLastRead = async (id: string, page: number, offset = 0): Promise<void> => {
  await ready();
  await getDb().runAsync('UPDATE documents SET last_read_page = ?, last_read_offset = ? WHERE id = ?', [
    page,
    offset,
    id,
  ]);
};

export const listBookmarks = async (docId: string): Promise<Bookmark[]> => {
  await ready();
  const rows = await getDb().getAllAsync<BookmarkRow>(
    'SELECT * FROM document_bookmarks WHERE doc_id = ? ORDER BY page, created_at',
    [docId]
  );
  return rows.map(rowToBookmark);
};

export const addBookmark = async (docId: string, page: number, name: string): Promise<Bookmark> => {
  await ready();
  const id = newId();
  const now = Date.now();
  await getDb().runAsync(
    'INSERT INTO document_bookmarks (id, doc_id, page, name, created_at) VALUES (?, ?, ?, ?, ?)',
    [id, docId, page, name, now]
  );
  return { id, docId, page, name, createdAt: now };
};

export const renameBookmark = async (id: string, name: string): Promise<void> => {
  await ready();
  await getDb().runAsync('UPDATE document_bookmarks SET name = ? WHERE id = ?', [name, id]);
};

export const deleteBookmark = async (id: string): Promise<void> => {
  await ready();
  await getDb().runAsync('DELETE FROM document_bookmarks WHERE id = ?', [id]);
};

// ─── Annotation drafts (Phase 15) ────────────────────────────────────────────
// Blob-level only: the library layer stays ignorant of the annotate model —
// the typed codec lives in src/lib/annotate (annotationsJson + drafts).
// Like reading state, draft writes never bump documents.updated_at: working
// state must not re-dirty backup or churn the date sort.

export const listAnnotationRows = async (
  docId: string
): Promise<{ page: number; data: string }[]> => {
  await ready();
  return getDb().getAllAsync<{ page: number; data: string }>(
    'SELECT page, data FROM document_annotations WHERE doc_id = ? ORDER BY page',
    [docId]
  );
};

export const upsertAnnotationRow = async (
  docId: string,
  page: number,
  data: string
): Promise<void> => {
  await ready();
  await getDb().runAsync(
    `INSERT INTO document_annotations (doc_id, page, data, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(doc_id, page) DO UPDATE SET data = excluded.data,
       updated_at = excluded.updated_at`,
    [docId, page, data, Date.now()]
  );
};

export const deleteAnnotationRow = async (docId: string, page: number): Promise<void> => {
  await ready();
  await getDb().runAsync('DELETE FROM document_annotations WHERE doc_id = ? AND page = ?', [
    docId,
    page,
  ]);
};

export const deleteDocumentAnnotations = async (docId: string): Promise<void> => {
  await ready();
  await getDb().runAsync('DELETE FROM document_annotations WHERE doc_id = ?', [docId]);
};

/** Pages with unsaved markup — the detail screen's draft badge. */
export const countAnnotatedPages = async (docId: string): Promise<number> => {
  await ready();
  const row = await getDb().getFirstAsync<{ n: number }>(
    'SELECT COUNT(*) AS n FROM document_annotations WHERE doc_id = ?',
    [docId]
  );
  return row?.n ?? 0;
};

export const touchLastOpened = async (id: string): Promise<void> => {
  await ready();
  // Deliberately does NOT bump updated_at — reading a document must not
  // churn the "date" sort.
  await getDb().runAsync('UPDATE documents SET last_opened_at = ? WHERE id = ?', [Date.now(), id]);
  void recordActivity({ eventType: 'document.opened', docId: id });
};

export const libraryStats = async (): Promise<LibraryStats> => {
  await ready();
  const row = await getDb().getFirstAsync<{ documents: number; trashed: number; totalBytes: number | null }>(
    // Hidden subtrees stay out of the counts too — stats are a leak path.
    `SELECT
       SUM(CASE WHEN trashed_at IS NULL THEN 1 ELSE 0 END) AS documents,
       SUM(CASE WHEN trashed_at IS NOT NULL THEN 1 ELSE 0 END) AS trashed,
       SUM(file_size) AS totalBytes
     FROM documents WHERE ${hiddenExclusion()}`
  );
  return {
    documents: row?.documents ?? 0,
    trashed: row?.trashed ?? 0,
    totalBytes: row?.totalBytes ?? 0,
  };
};

// ─── Folders ─────────────────────────────────────────────────────────────────

export const listFolders = async (): Promise<LocalFolder[]> => {
  await ready();
  const rows = await getDb().getAllAsync<FolderRow>('SELECT * FROM folders ORDER BY name COLLATE NOCASE');
  return rows.map(rowToFolder);
};

export const createFolder = async (name: string, parentId: string | null = null): Promise<LocalFolder> => {
  await ready();
  const id = newId();
  const now = Date.now();
  await getDb().runAsync('INSERT INTO folders (id, parent_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [
    id,
    parentId,
    name,
    now,
    now,
  ]);
  return { id, parentId, name, locked: false, hidden: false, createdAt: now, updatedAt: now };
};

export const renameFolder = async (id: string, name: string): Promise<void> => {
  await ready();
  await getDb().runAsync('UPDATE folders SET name = ?, updated_at = ? WHERE id = ?', [name, Date.now(), id]);
};

/** Folder security flags (Phase 8). Callers gate these behind requireUnlock —
 *  the store just persists. */
export const setFolderFlags = async (
  id: string,
  flags: { locked?: boolean; hidden?: boolean }
): Promise<void> => {
  await ready();
  const sets: string[] = [];
  const params: (string | number)[] = [];
  if (flags.locked !== undefined) {
    sets.push('locked = ?');
    params.push(flags.locked ? 1 : 0);
  }
  if (flags.hidden !== undefined) {
    sets.push('hidden = ?');
    params.push(flags.hidden ? 1 : 0);
  }
  if (sets.length === 0) return;
  sets.push('updated_at = ?');
  params.push(Date.now(), id);
  await getDb().runAsync(`UPDATE folders SET ${sets.join(', ')} WHERE id = ?`, params);
};

/** Re-parents a folder; throws on a move that would create a cycle. */
export const moveFolder = async (id: string, newParentId: string | null): Promise<void> => {
  await ready();
  const folders = await listFolders();
  if (wouldCreateCycle(folders, id, newParentId)) {
    throw new Error('Cannot move a folder into itself');
  }
  await getDb().runAsync('UPDATE folders SET parent_id = ?, updated_at = ? WHERE id = ?', [
    newParentId,
    Date.now(),
    id,
  ]);
};

/**
 * Deletes a folder AND its subtree of folders. Documents are NEVER deleted
 * by a folder operation: everything in the subtree moves to the deleted
 * folder's parent (root when top-level).
 */
export const deleteFolder = async (id: string): Promise<void> => {
  await ready();
  const db = getDb();
  const folder = await db.getFirstAsync<FolderRow>('SELECT * FROM folders WHERE id = ?', [id]);
  if (!folder) return;
  const subtree = buildFolderSubtree(id);
  await db.withExclusiveTransactionAsync(async (txn) => {
    const ids = await txn.getAllAsync<{ id: string }>(subtree.sql, subtree.params);
    const placeholders = ids.map(() => '?').join(',');
    await txn.runAsync(
      `UPDATE documents SET folder_id = ?, updated_at = ? WHERE folder_id IN (${placeholders})`,
      [folder.parent_id, Date.now(), ...ids.map((r) => r.id)]
    );
    // FK ON DELETE CASCADE removes the descendant folders with the root.
    await txn.runAsync('DELETE FROM folders WHERE id = ?', [id]);
  });
};

// ─── Tags ────────────────────────────────────────────────────────────────────

export const listTags = async (): Promise<LocalTag[]> => {
  await ready();
  const rows = await getDb().getAllAsync<TagRow>('SELECT * FROM tags ORDER BY name COLLATE NOCASE');
  return rows.map(rowToTag);
};

/** Idempotent by name (case-insensitive) — returns the existing tag on conflict. */
export const createTag = async (name: string, color?: string): Promise<LocalTag> => {
  await ready();
  const existing = await getDb().getFirstAsync<TagRow>('SELECT * FROM tags WHERE name = ? COLLATE NOCASE', [
    name,
  ]);
  if (existing) return rowToTag(existing);
  const id = newId();
  const now = Date.now();
  await getDb().runAsync('INSERT INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)', [
    id,
    name,
    color ?? null,
    now,
  ]);
  return { id, name, color, createdAt: now };
};

export const deleteTag = async (id: string): Promise<void> => {
  await ready();
  await getDb().runAsync('DELETE FROM tags WHERE id = ?', [id]); // FK cascades detach
};

export const attachTag = async (documentId: string, tagId: string): Promise<void> => {
  await ready();
  await getDb().runAsync('INSERT OR IGNORE INTO document_tags (document_id, tag_id) VALUES (?, ?)', [
    documentId,
    tagId,
  ]);
};

export const detachTag = async (documentId: string, tagId: string): Promise<void> => {
  await ready();
  await getDb().runAsync('DELETE FROM document_tags WHERE document_id = ? AND tag_id = ?', [
    documentId,
    tagId,
  ]);
};

export const listDocumentTagIds = async (documentId: string): Promise<string[]> => {
  await ready();
  const rows = await getDb().getAllAsync<{ tag_id: string }>(
    'SELECT tag_id FROM document_tags WHERE document_id = ?',
    [documentId]
  );
  return rows.map((r) => r.tag_id);
};

// ─── Maintenance ─────────────────────────────────────────────────────────────

/** Reclaims files no row references (see the write-ordering note above). */
export const sweepOrphanFiles = async (): Promise<number> => {
  await ready();
  const rows = await getDb().getAllAsync<{ file_path: string; thumbnail_path: string | null }>(
    'SELECT file_path, thumbnail_path FROM documents'
  );
  const referenced = new Set<string>();
  for (const row of rows) {
    referenced.add(row.file_path);
    if (row.thumbnail_path) referenced.add(row.thumbnail_path);
  }
  return sweepOrphans(referenced);
};

// ─── Activity trail ──────────────────────────────────────────────────────────
// Recording is fire-and-forget: every accessor swallows its own failure so a
// broken trail can never break the action it describes. The activityTracking
// flag gates writes here (the single funnel) rather than at each call site.

const ACTIVITY_RETENTION_DAYS = 90;
const ACTIVITY_MAX_ROWS = 5000;

export interface RecordActivityInput {
  eventType: string;
  docId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  status?: string;
  metadata?: Record<string, unknown>;
}

export const recordActivity = async (input: RecordActivityInput): Promise<void> => {
  try {
    if (!getFlags().activityTracking) return;
    await ready();
    const { sql, params } = buildInsertActivity({
      id: newId(),
      eventType: input.eventType,
      docId: input.docId ?? null,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      status: input.status ?? 'success',
      metadata: buildMetadata(input.metadata),
      sessionId: getActivitySessionId(),
      occurredAt: Date.now(),
    });
    await getDb().runAsync(sql, params);
  } catch (e) {
    console.warn('[activity] record failed', e);
  }
};

export const getActivityFeed = async (limit = 200, offset = 0): Promise<ActivityEntry[]> => {
  await ready();
  const { sql, params } = buildActivityFeed(limit, offset);
  const rows = await getDb().getAllAsync<ActivityRow>(sql, params);
  return rows.map(rowToActivityEntry);
};

export const getDocumentActivity = async (docId: string, limit = 100): Promise<ActivityEntry[]> => {
  await ready();
  const { sql, params } = buildDocActivity(docId, limit);
  const rows = await getDb().getAllAsync<ActivityRow>(sql, params);
  return rows.map(rowToActivityEntry);
};

/** Called from the document delete path: a removed document leaves no trace. */
export const purgeActivityForDoc = async (docId: string): Promise<void> => {
  try {
    await ready();
    const { sql, params } = buildPurgeActivityForDoc(docId);
    await getDb().runAsync(sql, params);
  } catch (e) {
    console.warn('[activity] purge failed', e);
  }
};

/** Boot-time retention: age first, then the row cap. Same posture as
 *  purgeExpiredTrash — local data gets local retention. */
export const pruneActivity = async (): Promise<void> => {
  try {
    await ready();
    const cutoff = Date.now() - ACTIVITY_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    const byAge = buildPruneActivityByAge(cutoff);
    await getDb().runAsync(byAge.sql, byAge.params);
    const byCount = buildPruneActivityByCount(ACTIVITY_MAX_ROWS);
    await getDb().runAsync(byCount.sql, byCount.params);
    const outbox = buildPruneOutbox(Date.now() - OUTBOX_FAILED_RETENTION_MS);
    await getDb().runAsync(outbox.sql, outbox.params);
  } catch (e) {
    console.warn('[activity] prune failed', e);
  }
};

// ─── Activity outbox ─────────────────────────────────────────────────────────

export const enqueueActivityOutbox = async (payload: object): Promise<void> => {
  try {
    if (!getFlags().activityTracking) return;
    await ready();
    const id = newId();
    const body = JSON.stringify({ ...payload, clientEventId: id });
    const { sql, params } = buildEnqueueOutbox(id, body, Date.now());
    await getDb().runAsync(sql, params);
  } catch (e) {
    console.warn('[activity] outbox enqueue failed', e);
  }
};

export const listDueActivityOutbox = async (limit = 50): Promise<OutboxRow[]> => {
  await ready();
  const { sql, params } = buildListDueOutbox(Date.now(), limit);
  return getDb().getAllAsync<OutboxRow>(sql, params);
};

export const deleteActivityOutbox = async (ids: string[]): Promise<void> => {
  if (ids.length === 0) return;
  await ready();
  const { sql, params } = buildDeleteOutbox(ids);
  await getDb().runAsync(sql, params);
};

export const markActivityOutboxFailure = async (id: string): Promise<void> => {
  await ready();
  const row = await getDb().getFirstAsync<{ attempts: number }>(
    'SELECT attempts FROM activity_outbox WHERE id = ?',
    [id]
  );
  const attempts = row?.attempts ?? 0;
  const { sql, params } = buildOutboxFailure(id, nextAttemptAt(attempts + 1), OUTBOX_MAX_ATTEMPTS);
  await getDb().runAsync(sql, params);
};

// ── AI extractions (Phase 23 §3) ────────────────────────────────────────────
// Blob-level like annotations: the typed codec lives in src/lib/ai/extraction.ts.
// Writes never bump documents.updated_at — derived data must not re-dirty
// backup or churn the date sort.

export const getExtractionRow = async (
  docId: string
): Promise<{ docType: string; data: string; extractedAt: number } | null> => {
  await ready();
  const row = await getDb().getFirstAsync<{ doc_type: string; data: string; extracted_at: number }>(
    'SELECT doc_type, data, extracted_at FROM document_extractions WHERE doc_id = ?',
    [docId]
  );
  return row ? { docType: row.doc_type, data: row.data, extractedAt: row.extracted_at } : null;
};

export const upsertExtractionRow = async (docId: string, docType: string, data: string): Promise<void> => {
  await ready();
  await getDb().runAsync(
    `INSERT INTO document_extractions (doc_id, doc_type, data, extracted_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(doc_id) DO UPDATE SET doc_type = excluded.doc_type, data = excluded.data,
       extracted_at = excluded.extracted_at`,
    [docId, docType, data, Date.now()]
  );
};

export const deleteExtractionRow = async (docId: string): Promise<void> => {
  await ready();
  await getDb().runAsync('DELETE FROM document_extractions WHERE doc_id = ?', [docId]);
};

/** Extractions of one doc type for live (non-trashed) documents, newest
 *  first — the expense export's input. */
export const listExtractionRowsByType = async (
  docType: string
): Promise<{ docId: string; name: string; data: string; extractedAt: number }[]> => {
  await ready();
  const rows = await getDb().getAllAsync<{ doc_id: string; name: string; data: string; extracted_at: number }>(
    `SELECT e.doc_id, d.name, e.data, e.extracted_at
       FROM document_extractions e JOIN documents d ON d.id = e.doc_id
      WHERE e.doc_type = ? AND d.trashed_at IS NULL
      ORDER BY e.extracted_at DESC`,
    [docType]
  );
  return rows.map((r) => ({ docId: r.doc_id, name: r.name, data: r.data, extractedAt: r.extracted_at }));
};

// ── Duplicate detection (Phase 23 §3, no AI) ────────────────────────────────

export interface DuplicateMatches {
  /** Byte-identical files (same MD5). */
  exact: LocalDocument[];
  /** Different bytes, near-identical text (SimHash) — usually a re-scan. */
  near: LocalDocument[];
}

/** Live (non-trashed) documents duplicating `docId`. Near matches exclude
 *  exact ones. The SimHash comparison runs in JS over the fingerprints only
 *  (16-char strings), which stays cheap for libraries of thousands. */
export const findDuplicates = async (docId: string): Promise<DuplicateMatches> => {
  await ready();
  const db = getDb();
  const self = await db.getFirstAsync<{ content_md5: string | null; simhash: string | null }>(
    `SELECT d.content_md5, t.simhash FROM documents d LEFT JOIN document_text t ON t.doc_id = d.id WHERE d.id = ?`,
    [docId]
  );
  if (!self) return { exact: [], near: [] };
  const exact = self.content_md5
    ? await db.getAllAsync<DocumentRow>(
        'SELECT * FROM documents WHERE content_md5 = ? AND id != ? AND trashed_at IS NULL ORDER BY created_at',
        [self.content_md5, docId]
      )
    : [];
  const exactIds = new Set(exact.map((r) => r.id));
  let near: DocumentRow[] = [];
  if (self.simhash) {
    const candidates = await db.getAllAsync<{ doc_id: string; simhash: string }>(
      `SELECT t.doc_id, t.simhash FROM document_text t JOIN documents d ON d.id = t.doc_id
        WHERE t.simhash IS NOT NULL AND t.doc_id != ? AND d.trashed_at IS NULL`,
      [docId]
    );
    const ids = candidates.filter((c) => !exactIds.has(c.doc_id) && isNearDuplicate(self.simhash, c.simhash)).map((c) => c.doc_id);
    if (ids.length > 0) {
      near = await db.getAllAsync<DocumentRow>(
        `SELECT * FROM documents WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at`,
        ids
      );
    }
  }
  return { exact: exact.map(rowToDocument), near: near.map(rowToDocument) };
};

/** Fills content_md5 / simhash for rows that predate migration 10, a batch
 *  at a time (native MD5 of a big file is a few ms each; batching keeps the
 *  deferred boot pass from stalling the JS thread). Returns rows updated. */
export const backfillDuplicateKeys = async (batch = 25): Promise<number> => {
  await ready();
  const db = getDb();
  const docs = await db.getAllAsync<{ id: string; file_path: string }>(
    'SELECT id, file_path FROM documents WHERE content_md5 IS NULL AND trashed_at IS NULL LIMIT ?',
    [batch]
  );
  let n = 0;
  for (const d of docs) {
    // '' marks "tried, unreadable" so a missing file isn't re-hashed forever.
    await db.runAsync('UPDATE documents SET content_md5 = ? WHERE id = ?', [fileMd5(d.file_path) ?? '', d.id]);
    n++;
  }
  const texts = await db.getAllAsync<{ doc_id: string; content: string }>(
    'SELECT doc_id, content FROM document_text WHERE simhash IS NULL LIMIT ?',
    [batch]
  );
  for (const t of texts) {
    await db.runAsync('UPDATE document_text SET simhash = ? WHERE doc_id = ?', [simhash(t.content) ?? '', t.doc_id]);
    n++;
  }
  return n;
};
