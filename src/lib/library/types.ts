/**
 * Types for the local-first library — the on-device document store that is
 * the SOURCE OF TRUTH for organization state (folders, tags, favorites, pin,
 * archive, trash, sort/filter). The backend deliberately holds none of this:
 * it has no such fields, and its metadata PATCH is a full replace that would
 * clobber `metadata.jobId` (breaking downloads) if we tried to smuggle flags
 * through it.
 *
 * Conventions:
 * - Timestamps are INTEGER ms epoch (Date.now()).
 * - `filePath` is RELATIVE to the library directory — the app container path
 *   changes on every install/update, so absolute URIs must never be persisted.
 */

export type DocumentSource = 'scan' | 'import' | 'cloud-download' | 'tool';

export interface LocalDocument {
  id: string;
  name: string;
  /** Lowercase extension without the dot ('pdf', 'jpg') — server convention. */
  fileType: string;
  mimeType?: string;
  fileSize: number;
  /** Relative to the library dir, e.g. 'docs/<id>.pdf'. */
  filePath: string;
  thumbnailPath?: string;
  pageCount?: number;
  /** Cloud link: the server document id, when known. UNIQUE — drives import dedupe. */
  serverId?: string;
  /** The job that produced this file, when it came from the pipeline. */
  jobId?: string;
  orgId?: string;
  source: DocumentSource;
  folderId: string | null;
  favorite: boolean;
  pinned: boolean;
  archived: boolean;
  /** Set = soft-deleted (local Trash, 30-day retention); null = live. */
  trashedAt: number | null;
  lastOpenedAt: number | null;
  /** When this document last reached the cloud (Phase 9); null or older
   *  than updatedAt = pending backup. */
  syncedAt: number | null;
  /** Last page read in the viewer (0-indexed); null = never opened there. */
  lastReadPage: number | null;
  /** Reserved sub-page scroll precision (always 0 in v1). */
  lastReadOffset: number | null;
  createdAt: number;
  updatedAt: number;
}

/** A saved position inside one document (Phase 12). */
export interface Bookmark {
  id: string;
  docId: string;
  /** 0-indexed page. */
  page: number;
  name: string;
  createdAt: number;
}

export interface BookmarkRow {
  id: string;
  doc_id: string;
  page: number;
  name: string;
  created_at: number;
}

export const rowToBookmark = (r: BookmarkRow): Bookmark => ({
  id: r.id,
  docId: r.doc_id,
  page: r.page,
  name: r.name,
  createdAt: r.created_at,
});

export interface LocalFolder {
  id: string;
  parentId: string | null;
  name: string;
  /** Opening requires the app credential (Phase 8). */
  locked: boolean;
  /** Folder + subtree excluded from browsing/search/recents/stats. */
  hidden: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface LocalTag {
  id: string;
  name: string;
  color?: string;
  createdAt: number;
}

/** Patchable organization fields on a document. */
export interface LocalDocumentPatch {
  name?: string;
  /** null moves the document to the root. */
  folderId?: string | null;
  favorite?: boolean;
  pinned?: boolean;
  archived?: boolean;
}

export type LibrarySort = 'name' | 'date' | 'size';

/**
 * The one query object every library list runs through. Semantics:
 * - `q`: case-insensitive SUBSTRING match on name (LIKE-escaped).
 * - `folderId`: 'root' = documents with no folder; undefined = all folders.
 * - `tagIds`: documents carrying ALL listed tags.
 * - `archived`: undefined = archived EXCLUDED (default browsing);
 *   true = archived only; false = explicitly non-archived.
 * - `trashed`: default false; true = the Trash view (ordered trashedAt desc).
 * - `pinnedFirst`: prefix ordering with pinned docs (ignored in trash).
 */
export interface LibraryQuery {
  q?: string;
  folderId?: string | 'root';
  tagIds?: string[];
  types?: string[];
  dateFrom?: number;
  dateTo?: number;
  sizeMin?: number;
  sizeMax?: number;
  favorite?: boolean;
  archived?: boolean;
  trashed?: boolean;
  sort?: LibrarySort;
  dir?: 'asc' | 'desc';
  pinnedFirst?: boolean;
  limit?: number;
  offset?: number;
  /** Include documents inside hidden-folder subtrees (Phase 8). Off by
   *  default — set only after requireUnlock (the Files "show hidden" flow). */
  includeHidden?: boolean;
}

export interface LibraryStats {
  documents: number;
  trashed: number;
  totalBytes: number;
}

// ─── Row mappers (SQLite rows use snake_case and 0/1 booleans) ──────────────

export interface DocumentRow {
  id: string;
  name: string;
  file_type: string;
  mime_type: string | null;
  file_size: number;
  file_path: string;
  thumbnail_path: string | null;
  page_count: number | null;
  server_id: string | null;
  job_id: string | null;
  org_id: string | null;
  source: string;
  folder_id: string | null;
  favorite: number;
  pinned: number;
  archived: number;
  trashed_at: number | null;
  last_opened_at: number | null;
  synced_at: number | null;
  last_read_page: number | null;
  last_read_offset: number | null;
  created_at: number;
  updated_at: number;
}

export const rowToDocument = (r: DocumentRow): LocalDocument => ({
  id: r.id,
  name: r.name,
  fileType: r.file_type,
  mimeType: r.mime_type ?? undefined,
  fileSize: r.file_size,
  filePath: r.file_path,
  thumbnailPath: r.thumbnail_path ?? undefined,
  pageCount: r.page_count ?? undefined,
  serverId: r.server_id ?? undefined,
  jobId: r.job_id ?? undefined,
  orgId: r.org_id ?? undefined,
  source: r.source as DocumentSource,
  folderId: r.folder_id,
  favorite: r.favorite === 1,
  pinned: r.pinned === 1,
  archived: r.archived === 1,
  trashedAt: r.trashed_at,
  lastOpenedAt: r.last_opened_at,
  syncedAt: r.synced_at ?? null,
  lastReadPage: r.last_read_page ?? null,
  lastReadOffset: r.last_read_offset ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export interface FolderRow {
  id: string;
  parent_id: string | null;
  name: string;
  locked: number;
  hidden: number;
  created_at: number;
  updated_at: number;
}

export const rowToFolder = (r: FolderRow): LocalFolder => ({
  id: r.id,
  parentId: r.parent_id,
  name: r.name,
  locked: r.locked === 1,
  hidden: r.hidden === 1,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export interface TagRow {
  id: string;
  name: string;
  color: string | null;
  created_at: number;
}

export const rowToTag = (r: TagRow): LocalTag => ({
  id: r.id,
  name: r.name,
  color: r.color ?? undefined,
  createdAt: r.created_at,
});

/**
 * Extracted text for one document (Phase 5). 'ocr' = as returned by the
 * backend OCR sidecar; 'edited' = the user touched it, so a re-extract
 * should warn before overwriting. Pages are form-feed (\f) separated.
 */
/** Where a document's text came from. 'text-layer' (Phase 9) = the PDF's own
 *  text, extracted on-device — exact, not a recognition guess like 'ocr'. */
export type DocumentTextSource = 'ocr' | 'edited' | 'text-layer';

export interface DocumentText {
  docId: string;
  content: string;
  source: DocumentTextSource;
  language?: string;
  updatedAt: number;
}

export interface DocumentTextRow {
  doc_id: string;
  content: string;
  source: string;
  language: string | null;
  updated_at: number;
}

export const rowToDocumentText = (r: DocumentTextRow): DocumentText => ({
  docId: r.doc_id,
  content: r.content,
  source: r.source === 'edited' || r.source === 'text-layer' ? r.source : 'ocr',
  language: r.language ?? undefined,
  updatedAt: r.updated_at,
});

// ─── Activity trail ───

export interface ActivityEntry {
  id: string;
  eventType: string;
  docId: string | null;
  /** Joined at read time; null when the row has no document, undefined when
   *  the query did not join (per-document timeline already knows the doc). */
  docTitle?: string | null;
  entityType: string | null;
  entityId: string | null;
  status: string;
  metadata: Record<string, unknown> | null;
  sessionId: string | null;
  occurredAt: number;
}

export interface ActivityRow {
  id: string;
  event_type: string;
  doc_id: string | null;
  doc_title?: string | null;
  entity_type: string | null;
  entity_id: string | null;
  status: string;
  metadata: string | null;
  session_id: string | null;
  occurred_at: number;
}

export const rowToActivityEntry = (r: ActivityRow): ActivityEntry => {
  let metadata: Record<string, unknown> | null = null;
  if (r.metadata) {
    try {
      metadata = JSON.parse(r.metadata) as Record<string, unknown>;
    } catch {
      metadata = null;
    }
  }
  return {
    id: r.id,
    eventType: r.event_type,
    docId: r.doc_id,
    docTitle: r.doc_title,
    entityType: r.entity_type,
    entityId: r.entity_id,
    status: r.status,
    metadata,
    sessionId: r.session_id,
    occurredAt: r.occurred_at,
  };
};

export interface OutboxRow {
  id: string;
  payload: string;
  status: 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED';
  attempts: number;
  next_attempt_at: number | null;
  created_at: number;
}
