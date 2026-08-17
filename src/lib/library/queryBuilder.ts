/**
 * Pure SQL builders for the library store — every function returns
 * `{sql, params}` and touches no native module, so the exact SQL each
 * LibraryQuery produces is unit-tested in Node. db.ts executes the output.
 *
 * Clause order is deterministic on purpose: tests assert whole SQL strings.
 */

import type { LibraryQuery, LocalDocumentPatch, LocalFolder } from './types';

export type SqlValue = string | number | null;

export interface BuiltQuery {
  sql: string;
  params: SqlValue[];
}

/** Escapes LIKE wildcards so user input matches literally. */
export const escapeLike = (s: string): string => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/**
 * WHERE fragment excluding documents inside hidden-folder SUBTREES (Phase 8).
 * A recursive CTE walks down from every hidden folder so nesting a normal
 * folder inside a hidden one hides its contents too. Root documents pass.
 * Applied by list/recents/text-search/stats alike — one leak path is all it
 * takes, so every read goes through this fragment unless includeHidden.
 * `col` is the (possibly table-qualified) folder_id column.
 */
export const hiddenExclusion = (col = 'folder_id'): string =>
  `(${col} IS NULL OR ${col} NOT IN (` +
  'WITH RECURSIVE hidden_tree(id) AS (' +
  'SELECT id FROM folders WHERE hidden = 1 ' +
  'UNION ALL SELECT f.id FROM folders f JOIN hidden_tree h ON f.parent_id = h.id' +
  ') SELECT id FROM hidden_tree))';

/**
 * SELECT for documents. Filter semantics documented on LibraryQuery.
 * Default browsing hides archived AND trashed documents.
 */
export const buildListDocuments = (query: LibraryQuery): BuiltQuery => {
  const where: string[] = [];
  const params: SqlValue[] = [];

  if (query.trashed) {
    where.push('trashed_at IS NOT NULL');
  } else {
    where.push('trashed_at IS NULL');
    // Archived is a shelf, not a state you browse past: excluded unless the
    // caller asks for it (true = archived only, false = explicitly live).
    if (query.archived === undefined || query.archived === false) {
      where.push('archived = 0');
    } else {
      where.push('archived = 1');
    }
  }

  if (query.q) {
    where.push("name LIKE ? ESCAPE '\\' COLLATE NOCASE");
    params.push(`%${escapeLike(query.q)}%`);
  }

  if (query.folderId === 'root') {
    where.push('folder_id IS NULL');
  } else if (query.folderId) {
    where.push('folder_id = ?');
    params.push(query.folderId);
  }

  if (query.tagIds && query.tagIds.length > 0) {
    // AND semantics: the document must carry every listed tag.
    const placeholders = query.tagIds.map(() => '?').join(',');
    where.push(
      `id IN (SELECT document_id FROM document_tags WHERE tag_id IN (${placeholders}) GROUP BY document_id HAVING COUNT(DISTINCT tag_id) = ?)`
    );
    params.push(...query.tagIds, query.tagIds.length);
  }

  if (query.types && query.types.length > 0) {
    const placeholders = query.types.map(() => '?').join(',');
    where.push(`file_type IN (${placeholders})`);
    params.push(...query.types);
  }

  if (query.dateFrom !== undefined) {
    where.push('created_at >= ?');
    params.push(query.dateFrom);
  }
  if (query.dateTo !== undefined) {
    where.push('created_at <= ?');
    params.push(query.dateTo);
  }
  if (query.sizeMin !== undefined) {
    where.push('file_size >= ?');
    params.push(query.sizeMin);
  }
  if (query.sizeMax !== undefined) {
    where.push('file_size <= ?');
    params.push(query.sizeMax);
  }
  if (query.favorite) {
    where.push('favorite = 1');
  }

  if (!query.includeHidden) {
    where.push(hiddenExclusion());
  }

  const order: string[] = [];
  if (query.trashed) {
    order.push('trashed_at DESC');
  } else {
    if (query.pinnedFirst ?? true) order.push('pinned DESC');
    const sort = query.sort ?? 'date';
    const dir = query.dir ?? (sort === 'name' ? 'asc' : 'desc');
    const dirSql = dir === 'asc' ? 'ASC' : 'DESC';
    if (sort === 'name') order.push(`name COLLATE NOCASE ${dirSql}`);
    else if (sort === 'size') order.push(`file_size ${dirSql}`);
    else order.push(`created_at ${dirSql}`);
    // Stable tiebreak so pagination never straddles equal keys.
    order.push('created_at DESC', 'id');
  }

  let sql = `SELECT * FROM documents WHERE ${where.join(' AND ')} ORDER BY ${order.join(', ')}`;
  if (query.limit !== undefined) {
    sql += ' LIMIT ?';
    params.push(query.limit);
    if (query.offset !== undefined) {
      sql += ' OFFSET ?';
      params.push(query.offset);
    }
  }
  return { sql, params };
};

/**
 * Documents pending cloud backup (Phase 9): live, never-synced or touched
 * since the last sync. Hidden subtrees are NOT excluded — backup is the
 * user's own account, and skipping hidden docs would silently strand them
 * with no cloud copy. Oldest-first so repeated capped runs make progress.
 */
export const buildPendingBackup = (limit: number): BuiltQuery => ({
  sql:
    'SELECT * FROM documents WHERE trashed_at IS NULL ' +
    'AND (synced_at IS NULL OR updated_at > synced_at) ' +
    'ORDER BY updated_at ASC LIMIT ?',
  params: [limit],
});

/** Recent documents: opened-or-created, newest first. */
export const buildRecentDocuments = (limit: number): BuiltQuery => ({
  sql:
    'SELECT * FROM documents WHERE trashed_at IS NULL AND archived = 0 ' +
    `AND ${hiddenExclusion()} ` +
    'ORDER BY COALESCE(last_opened_at, created_at) DESC LIMIT ?',
  params: [limit],
});

/** UPDATE for a document organization patch; always bumps updated_at. */
export const buildUpdateDocument = (
  id: string,
  patch: LocalDocumentPatch,
  now: number
): BuiltQuery | null => {
  const sets: string[] = [];
  const params: SqlValue[] = [];
  if (patch.name !== undefined) {
    sets.push('name = ?');
    params.push(patch.name);
  }
  if (patch.folderId !== undefined) {
    sets.push('folder_id = ?');
    params.push(patch.folderId);
  }
  if (patch.favorite !== undefined) {
    sets.push('favorite = ?');
    params.push(patch.favorite ? 1 : 0);
  }
  if (patch.pinned !== undefined) {
    sets.push('pinned = ?');
    params.push(patch.pinned ? 1 : 0);
  }
  if (patch.archived !== undefined) {
    sets.push('archived = ?');
    params.push(patch.archived ? 1 : 0);
  }
  if (sets.length === 0) return null;
  sets.push('updated_at = ?');
  params.push(now, id);
  return { sql: `UPDATE documents SET ${sets.join(', ')} WHERE id = ?`, params };
};

/**
 * Recursive CTE selecting a folder's id plus every descendant folder id.
 * Used by folder delete (subtree) and folder-scoped operations.
 */
export const buildFolderSubtree = (folderId: string): BuiltQuery => ({
  sql:
    'WITH RECURSIVE subtree(id) AS (' +
    'SELECT id FROM folders WHERE id = ? ' +
    'UNION ALL ' +
    'SELECT f.id FROM folders f JOIN subtree s ON f.parent_id = s.id' +
    ') SELECT id FROM subtree',
  params: [folderId],
});

/**
 * Whether re-parenting `folderId` under `newParentId` would create a cycle.
 * Pure walk over the flat folder list (the store passes all folders) —
 * a cycle exists when newParentId is folderId itself or a descendant of it.
 */
export const wouldCreateCycle = (
  folders: Pick<LocalFolder, 'id' | 'parentId'>[],
  folderId: string,
  newParentId: string | null
): boolean => {
  if (newParentId === null) return false;
  if (newParentId === folderId) return true;
  const byId = new Map(folders.map((f) => [f.id, f.parentId]));
  // Walk UP from the proposed parent; hitting folderId means the proposed
  // parent lives inside folderId's subtree. Visited-set guards pre-existing
  // corrupt cycles from hanging the walk.
  const visited = new Set<string>();
  let cursor: string | null | undefined = newParentId;
  while (cursor) {
    if (cursor === folderId) return true;
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    cursor = byId.get(cursor);
  }
  return false;
};

/**
 * Sanitizes user input into an FTS5-safe MATCH expression: each whitespace
 * token becomes a quoted prefix term ('"invoice"*'), joined by implicit AND.
 * Quoting neutralizes every FTS5 operator (AND/OR/NOT/NEAR, columns, parens);
 * stripping embedded double quotes keeps the terms themselves un-escapable.
 * Returns '' when nothing searchable remains — callers must skip the query.
 */
export const ftsMatchExpr = (q: string): string =>
  q
    .split(/\s+/)
    .map((term) => term.replace(/"/g, ''))
    .filter((term) => term.length > 0)
    .map((term) => `"${term}"*`)
    .join(' ');

/**
 * Full-text search over extracted document text (Phase 5). Returns document
 * rows plus a match snippet, best-first (bm25 rank). Trash and archive are
 * excluded to match default browsing; the caller passes the ALREADY-SANITIZED
 * match expression from ftsMatchExpr.
 */
export const buildTextSearch = (matchExpr: string, limit = 20): { sql: string; params: (string | number)[] } => ({
  sql:
    'SELECT d.*, snippet(document_text_fts, 0, \'\', \'\', \'…\', 12) AS snippet ' +
    'FROM document_text_fts JOIN documents d ON d.id = document_text_fts.doc_id ' +
    'WHERE document_text_fts MATCH ? AND d.trashed_at IS NULL AND d.archived = 0 ' +
    `AND ${hiddenExclusion('d.folder_id')} ` +
    'ORDER BY rank LIMIT ?',
  params: [matchExpr, limit],
});

/**
 * Full path of a folder ("Work / Invoices") from the flat list. Shared by
 * breadcrumbs and detail rows; null parent chain stops at root.
 */
export const folderPath = (
  folders: Pick<LocalFolder, 'id' | 'parentId' | 'name'>[],
  folderId: string | null
): string[] => {
  if (!folderId) return [];
  const byId = new Map(folders.map((f) => [f.id, f]));
  const path: string[] = [];
  const visited = new Set<string>();
  let cursor = byId.get(folderId);
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    path.unshift(cursor.name);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }
  return path;
};

// ─── Activity trail ───

export interface ActivityRowInput {
  id: string;
  eventType: string;
  docId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  status?: string;
  /** Whitelisted JSON string. Callers must never place titles, paths, or
   *  extracted text here — display names come from the JOIN at read time. */
  metadata?: string | null;
  sessionId?: string | null;
  occurredAt: number;
}

export const buildInsertActivity = (row: ActivityRowInput): BuiltQuery => ({
  sql:
    'INSERT INTO activity_log ' +
    '(id, event_type, doc_id, entity_type, entity_id, status, metadata, session_id, occurred_at) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  params: [
    row.id,
    row.eventType,
    row.docId ?? null,
    row.entityType ?? null,
    row.entityId ?? null,
    row.status ?? 'success',
    row.metadata ?? null,
    row.sessionId ?? null,
    row.occurredAt,
  ],
});

/**
 * Activity feed, newest first, with the document title JOINed in at read
 * time. Three row classes survive the WHERE:
 *  - rows with no document (auth, settings, ...)
 *  - rows whose document was deleted (d.id IS NULL → "Deleted document")
 *  - rows whose document is visible (hiddenExclusion — same fragment as every
 *    other read path; an activity feed must not become the one leak path
 *    that reveals a hidden folder's contents)
 */
export const buildActivityFeed = (limit: number, offset = 0): BuiltQuery => ({
  sql:
    'SELECT a.*, d.name AS doc_title FROM activity_log a ' +
    'LEFT JOIN documents d ON d.id = a.doc_id ' +
    `WHERE (a.doc_id IS NULL OR d.id IS NULL OR ${hiddenExclusion('d.folder_id')}) ` +
    'ORDER BY a.occurred_at DESC LIMIT ? OFFSET ?',
  params: [limit, offset],
});

/** Timeline for one document, newest first. The caller already holds a
 *  visible document, so no hidden filter is needed here. */
export const buildDocActivity = (docId: string, limit: number): BuiltQuery => ({
  sql:
    'SELECT * FROM activity_log WHERE doc_id = ? ORDER BY occurred_at DESC LIMIT ?',
  params: [docId, limit],
});

/** Deleting a document deletes its trail — a hidden or sensitive document
 *  must leave no trace in the feed after removal. */
export const buildPurgeActivityForDoc = (docId: string): BuiltQuery => ({
  sql: 'DELETE FROM activity_log WHERE doc_id = ?',
  params: [docId],
});

/** Age-based retention: drop rows older than the cutoff (ms epoch). */
export const buildPruneActivityByAge = (cutoff: number): BuiltQuery => ({
  sql: 'DELETE FROM activity_log WHERE occurred_at < ?',
  params: [cutoff],
});

/** Size-based retention: keep only the newest maxRows rows. */
export const buildPruneActivityByCount = (maxRows: number): BuiltQuery => ({
  sql:
    'DELETE FROM activity_log WHERE id NOT IN ' +
    '(SELECT id FROM activity_log ORDER BY occurred_at DESC LIMIT ?)',
  params: [maxRows],
});

// ─── Activity outbox (server-bound subset) ───

export const buildEnqueueOutbox = (
  id: string,
  payload: string,
  now: number
): BuiltQuery => ({
  sql:
    'INSERT INTO activity_outbox (id, payload, status, attempts, next_attempt_at, created_at) ' +
    "VALUES (?, ?, 'PENDING', 0, ?, ?)",
  params: [id, payload, now, now],
});

/** Due batch: PENDING or FAILED-but-retryable, oldest first. */
export const buildListDueOutbox = (now: number, limit: number): BuiltQuery => ({
  sql:
    "SELECT * FROM activity_outbox WHERE status IN ('PENDING','SYNCING') " +
    'AND (next_attempt_at IS NULL OR next_attempt_at <= ?) ' +
    'ORDER BY created_at ASC LIMIT ?',
  params: [now, limit],
});

export const buildDeleteOutbox = (ids: string[]): BuiltQuery => ({
  sql: `DELETE FROM activity_outbox WHERE id IN (${ids.map(() => '?').join(', ')})`,
  params: ids,
});

/**
 * Failure bookkeeping: attempts++ and schedule the retry. Rows that exhaust
 * maxAttempts flip to terminal FAILED (swept later); the backoff value is
 * computed by the caller so the schedule stays in one testable place.
 */
export const buildOutboxFailure = (
  id: string,
  nextAttemptAt: number,
  maxAttempts: number
): BuiltQuery => ({
  sql:
    'UPDATE activity_outbox SET attempts = attempts + 1, next_attempt_at = ?, ' +
    "status = CASE WHEN attempts + 1 >= ? THEN 'FAILED' ELSE 'PENDING' END " +
    'WHERE id = ?',
  params: [nextAttemptAt, maxAttempts, id],
});

/** Terminal-FAILED rows older than the cutoff are dropped for good. */
export const buildPruneOutbox = (cutoff: number): BuiltQuery => ({
  sql: "DELETE FROM activity_outbox WHERE status = 'FAILED' AND created_at < ?",
  params: [cutoff],
});
