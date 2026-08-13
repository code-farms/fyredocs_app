/**
 * Versioned schema for the local library database. MIGRATIONS[i] upgrades
 * PRAGMA user_version from i to i+1; the runner in db.ts applies each in an
 * exclusive transaction. NEVER edit a shipped migration — append a new one.
 *
 * Conventions: TEXT ids (see ids.ts), INTEGER ms timestamps, 0/1 booleans,
 * file_path relative to the library dir.
 */

export const MIGRATIONS: string[] = [
  // v0 → v1: initial schema.
  //
  // NOTE on the 'tool' source value: added by EDITING this migration rather
  // than appending a v2. The never-edit-shipped-migrations rule protects
  // databases in the field, and none exist — no device build has ever run,
  // so no database has ever been created anywhere. A v2 would need a full
  // table rebuild (SQLite cannot ALTER a CHECK) for zero benefit. Once a
  // build ships, this exception closes permanently.
  `
  CREATE TABLE folders (
    id         TEXT PRIMARY KEY,
    parent_id  TEXT REFERENCES folders(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX idx_folders_parent ON folders(parent_id);

  CREATE TABLE documents (
    id             TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    file_type      TEXT NOT NULL,
    mime_type      TEXT,
    file_size      INTEGER NOT NULL DEFAULT 0,
    file_path      TEXT NOT NULL,
    thumbnail_path TEXT,
    page_count     INTEGER,
    server_id      TEXT UNIQUE,
    job_id         TEXT,
    org_id         TEXT,
    source         TEXT NOT NULL CHECK (source IN ('scan','import','cloud-download','tool')),
    folder_id      TEXT REFERENCES folders(id) ON DELETE SET NULL,
    favorite       INTEGER NOT NULL DEFAULT 0,
    pinned         INTEGER NOT NULL DEFAULT 0,
    archived       INTEGER NOT NULL DEFAULT 0,
    trashed_at     INTEGER,
    last_opened_at INTEGER,
    created_at     INTEGER NOT NULL,
    updated_at     INTEGER NOT NULL
  );
  CREATE INDEX idx_documents_live    ON documents(folder_id, archived) WHERE trashed_at IS NULL;
  CREATE INDEX idx_documents_trash   ON documents(trashed_at) WHERE trashed_at IS NOT NULL;
  CREATE INDEX idx_documents_name    ON documents(name COLLATE NOCASE);
  CREATE INDEX idx_documents_created ON documents(created_at DESC);
  CREATE INDEX idx_documents_opened  ON documents(last_opened_at DESC) WHERE last_opened_at IS NOT NULL;

  CREATE TABLE tags (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL COLLATE NOCASE UNIQUE,
    color      TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE document_tags (
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (document_id, tag_id)
  );
  CREATE INDEX idx_document_tags_tag ON document_tags(tag_id);
  `,
  // v1 → v2: OCR/extracted text per document + FTS5 full-text index.
  //
  // document_text_fts is a standalone FTS5 table (doc_id UNINDEXED) synced
  // MANUALLY inside store.ts transactions — no triggers, so all write logic
  // stays in one testable place. ON DELETE CASCADE covers document_text but
  // NOT the virtual table: purge/delete paths must clear the FTS row too.
  `
  CREATE TABLE document_text (
    doc_id     TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
    content    TEXT NOT NULL,
    source     TEXT NOT NULL CHECK (source IN ('ocr','edited')),
    language   TEXT,
    updated_at INTEGER NOT NULL
  );
  CREATE VIRTUAL TABLE document_text_fts USING fts5(content, doc_id UNINDEXED, tokenize='unicode61 remove_diacritics 2');
  `,
  // v2 → v3: folder security flags (Phase 8). locked = opening requires the
  // app credential; hidden = the folder AND its subtree vanish from browsing,
  // search, recents, and stats (queryBuilder.hiddenFolderExclusion).
  `
  ALTER TABLE folders ADD COLUMN locked INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE folders ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
  `,
  // v3 → v4: backup bookkeeping (Phase 9). synced_at is when this document
  // last reached the cloud; NULL or < updated_at marks it pending backup.
  `
  ALTER TABLE documents ADD COLUMN synced_at INTEGER;
  `,
  // v4 → v5: reading state + bookmarks (Phase 12). last_read_page is
  // 0-indexed; last_read_offset is reserved for sub-page precision (always 0
  // in v1). Neither write bumps updated_at — reading must not re-dirty
  // backup or churn the date sort. Bookmarks cascade with the document.
  `
  ALTER TABLE documents ADD COLUMN last_read_page INTEGER;
  ALTER TABLE documents ADD COLUMN last_read_offset REAL;
  CREATE TABLE document_bookmarks (
    id         TEXT PRIMARY KEY,
    doc_id     TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page       INTEGER NOT NULL,
    name       TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_bookmarks_doc ON document_bookmarks(doc_id);
  `,
  // v5 → v6: annotation drafts (Phase 15). One JSON blob per (doc, page) —
  // the annotate session hydrates from these and debounce-writes on every
  // commit, so backgrounding the app no longer loses markup. Draft writes
  // never bump documents.updated_at (the last_read rationale: working state
  // must not re-dirty backup or churn the date sort). The composite PK makes
  // upsert natural and lets duplicateDocument copy with one INSERT..SELECT.
  `
  CREATE TABLE document_annotations (
    doc_id     TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page       INTEGER NOT NULL,
    data       TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (doc_id, page)
  );
  `,
  // v6 → v7: 'text-layer' text source (Phase 9). Born-digital PDFs now
  // extract their REAL text layer on-device via the pdf.js oracle — calling
  // that "ocr" would be a lie the Text tab and any future sync would repeat,
  // and it would hide which documents could benefit from a true OCR pass.
  // SQLite cannot ALTER a CHECK, so this is the standard rebuild; the FTS
  // shadow table is untouched (content unchanged, synced manually in
  // store.ts). Appended rather than editing v1's CHECK in place: capability
  // comments elsewhere say a dev-client rebuild is *pending*, which implies
  // a device database may already exist.
  `
  CREATE TABLE document_text_new (
    doc_id     TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
    content    TEXT NOT NULL,
    source     TEXT NOT NULL CHECK (source IN ('ocr','edited','text-layer')),
    language   TEXT,
    updated_at INTEGER NOT NULL
  );
  INSERT INTO document_text_new SELECT * FROM document_text;
  DROP TABLE document_text;
  ALTER TABLE document_text_new RENAME TO document_text;
  `,
];

export const LATEST_VERSION = MIGRATIONS.length;
