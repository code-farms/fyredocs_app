/// <reference types="jest" />
/**
 * Pure-layer tests for the local library: SQL builders (the exact SQL each
 * LibraryQuery produces), LIKE escaping, tag-AND semantics, folder cycle
 * detection, naming helpers, row mappers, and schema sanity.
 */

import { duplicateName, fileKindFromName, newId, stripExtension } from '../ids';
import {
  buildFolderSubtree,
  buildListDocuments,
  buildPendingBackup,
  buildRecentDocuments,
  buildTextSearch,
  buildUpdateDocument,
  escapeLike,
  folderPath,
  ftsMatchExpr,
  hiddenExclusion,
  wouldCreateCycle,
} from '../queryBuilder';
import { LATEST_VERSION, MIGRATIONS } from '../schema';
import { rowToDocument, type DocumentRow } from '../types';

describe('hiddenExclusion (Phase 8)', () => {
  it('recursively excludes hidden-folder subtrees, passes root documents', () => {
    expect(hiddenExclusion()).toBe(
      '(folder_id IS NULL OR folder_id NOT IN (' +
        'WITH RECURSIVE hidden_tree(id) AS (' +
        'SELECT id FROM folders WHERE hidden = 1 ' +
        'UNION ALL SELECT f.id FROM folders f JOIN hidden_tree h ON f.parent_id = h.id' +
        ') SELECT id FROM hidden_tree))'
    );
    expect(hiddenExclusion('d.folder_id')).toContain('(d.folder_id IS NULL OR d.folder_id NOT IN');
  });
});

describe('buildListDocuments', () => {
  it('default browsing excludes trashed AND archived, sorts date desc with pinned first', () => {
    const { sql, params } = buildListDocuments({});
    expect(sql).toBe(
      'SELECT * FROM documents WHERE trashed_at IS NULL AND archived = 0 ' +
        `AND ${hiddenExclusion()} ` +
        'ORDER BY pinned DESC, created_at DESC, created_at DESC, id'
    );
    expect(params).toEqual([]);
  });

  it('includeHidden drops the hidden-subtree exclusion (unlock-gated flows only)', () => {
    expect(buildListDocuments({ includeHidden: true }).sql).not.toContain('hidden_tree');
    expect(buildListDocuments({}).sql).toContain('hidden_tree');
    // The other read paths carry the exclusion too — every one is a leak path.
    expect(buildRecentDocuments(5).sql).toContain('hidden_tree');
    expect(buildTextSearch('"x"*').sql).toContain('hidden_tree');
  });

  it('substring search is LIKE-escaped and case-insensitive', () => {
    const { sql, params } = buildListDocuments({ q: '50%_off\\deal' });
    expect(sql).toContain("name LIKE ? ESCAPE '\\' COLLATE NOCASE");
    expect(params).toEqual(['%50\\%\\_off\\\\deal%']);
    expect(escapeLike('a%b_c\\d')).toBe('a\\%b\\_c\\\\d');
  });

  it("folderId 'root' means folder_id IS NULL; an id means equality", () => {
    expect(buildListDocuments({ folderId: 'root' }).sql).toContain('folder_id IS NULL');
    const withId = buildListDocuments({ folderId: 'f1' });
    expect(withId.sql).toContain('folder_id = ?');
    expect(withId.params).toEqual(['f1']);
  });

  it('tag filter uses AND semantics via HAVING COUNT', () => {
    const { sql, params } = buildListDocuments({ tagIds: ['t1', 't2'] });
    expect(sql).toContain(
      'id IN (SELECT document_id FROM document_tags WHERE tag_id IN (?,?) ' +
        'GROUP BY document_id HAVING COUNT(DISTINCT tag_id) = ?)'
    );
    expect(params).toEqual(['t1', 't2', 2]);
  });

  it('type, date, size, and favorite filters compose in declaration order', () => {
    const { sql, params } = buildListDocuments({
      types: ['pdf', 'jpg'],
      dateFrom: 100,
      dateTo: 200,
      sizeMin: 1_000,
      sizeMax: 5_000,
      favorite: true,
    });
    expect(sql).toContain('file_type IN (?,?)');
    expect(sql).toContain('created_at >= ?');
    expect(sql).toContain('created_at <= ?');
    expect(sql).toContain('file_size >= ?');
    expect(sql).toContain('file_size <= ?');
    expect(sql).toContain('favorite = 1');
    expect(params).toEqual(['pdf', 'jpg', 100, 200, 1_000, 5_000]);
  });

  it('archived: true browses the archive shelf only', () => {
    expect(buildListDocuments({ archived: true }).sql).toContain('archived = 1');
    expect(buildListDocuments({ archived: false }).sql).toContain('archived = 0');
  });

  it('trash view sorts by trashed_at desc and ignores pinnedFirst', () => {
    const { sql } = buildListDocuments({ trashed: true, pinnedFirst: true });
    expect(sql).toContain('trashed_at IS NOT NULL');
    expect(sql).toContain('ORDER BY trashed_at DESC');
    expect(sql).not.toContain('pinned DESC');
    expect(sql).not.toContain('archived');
  });

  it('name sort defaults ascending; size defaults descending; dir overrides', () => {
    expect(buildListDocuments({ sort: 'name' }).sql).toContain('name COLLATE NOCASE ASC');
    expect(buildListDocuments({ sort: 'size' }).sql).toContain('file_size DESC');
    expect(buildListDocuments({ sort: 'name', dir: 'desc' }).sql).toContain('name COLLATE NOCASE DESC');
  });

  it('pinnedFirst false drops the pinned prefix', () => {
    expect(buildListDocuments({ pinnedFirst: false }).sql).not.toContain('pinned DESC');
  });

  it('limit/offset append bound params', () => {
    const { sql, params } = buildListDocuments({ limit: 20, offset: 40 });
    expect(sql).toMatch(/LIMIT \? OFFSET \?$/);
    expect(params.slice(-2)).toEqual([20, 40]);
  });
});

describe('buildPendingBackup (Phase 9)', () => {
  it('selects live never-synced-or-dirty docs, oldest first, INCLUDING hidden', () => {
    const { sql, params } = buildPendingBackup(25);
    expect(sql).toBe(
      'SELECT * FROM documents WHERE trashed_at IS NULL ' +
        'AND (synced_at IS NULL OR updated_at > synced_at) ' +
        'ORDER BY updated_at ASC LIMIT ?'
    );
    // Deliberately no hidden-subtree exclusion: backup must not strand
    // hidden documents without a cloud copy.
    expect(sql).not.toContain('hidden_tree');
    expect(params).toEqual([25]);
  });
});

describe('buildRecentDocuments', () => {
  it('orders by opened-or-created and excludes trash/archive', () => {
    const { sql, params } = buildRecentDocuments(10);
    expect(sql).toContain('COALESCE(last_opened_at, created_at) DESC');
    expect(sql).toContain('trashed_at IS NULL AND archived = 0');
    expect(params).toEqual([10]);
  });
});

describe('buildUpdateDocument', () => {
  it('builds only the given fields and always bumps updated_at', () => {
    const built = buildUpdateDocument('d1', { name: 'New', favorite: true }, 1234);
    expect(built?.sql).toBe('UPDATE documents SET name = ?, favorite = ?, updated_at = ? WHERE id = ?');
    expect(built?.params).toEqual(['New', 1, 1234, 'd1']);
  });

  it('folderId null moves to root; empty patch returns null', () => {
    const built = buildUpdateDocument('d1', { folderId: null }, 1);
    expect(built?.params).toEqual([null, 1, 'd1']);
    expect(buildUpdateDocument('d1', {}, 1)).toBeNull();
  });
});

describe('folder helpers', () => {
  const folders = [
    { id: 'a', parentId: null, name: 'A' },
    { id: 'b', parentId: 'a', name: 'B' },
    { id: 'c', parentId: 'b', name: 'C' },
    { id: 'x', parentId: null, name: 'X' },
  ];

  it('buildFolderSubtree emits a recursive CTE', () => {
    const { sql, params } = buildFolderSubtree('a');
    expect(sql).toContain('WITH RECURSIVE subtree(id)');
    expect(sql).toContain('JOIN subtree s ON f.parent_id = s.id');
    expect(params).toEqual(['a']);
  });

  it('wouldCreateCycle catches self, descendant, and corrupt-cycle cases', () => {
    expect(wouldCreateCycle(folders, 'a', 'a')).toBe(true); // own parent
    expect(wouldCreateCycle(folders, 'a', 'c')).toBe(true); // into own subtree
    expect(wouldCreateCycle(folders, 'b', 'x')).toBe(false); // sibling tree
    expect(wouldCreateCycle(folders, 'b', null)).toBe(false); // to root
    // Pre-existing corruption (a↔b) must not hang the walk.
    const corrupt = [
      { id: 'a', parentId: 'b' },
      { id: 'b', parentId: 'a' },
    ];
    expect(wouldCreateCycle(corrupt, 'z', 'a')).toBe(true);
  });

  it('folderPath walks up to root', () => {
    expect(folderPath(folders, 'c')).toEqual(['A', 'B', 'C']);
    expect(folderPath(folders, 'a')).toEqual(['A']);
    expect(folderPath(folders, null)).toEqual([]);
  });
});

describe('ids helpers', () => {
  it('newId is unique-ish and time-prefixed', () => {
    const a = newId();
    const b = newId();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[a-z0-9]+-[0-9a-f]{12}$/);
  });

  it('duplicateName increments against existing names case-insensitively', () => {
    expect(duplicateName('Report', [])).toBe('Report (copy)');
    expect(duplicateName('Report', ['Report (copy)'])).toBe('Report (copy 2)');
    expect(duplicateName('Report (copy)', ['report (COPY)', 'Report (copy 2)'])).toBe('Report (copy 3)');
  });

  it('fileKindFromName maps known extensions, normalizes jpeg, falls back to pdf', () => {
    expect(fileKindFromName('report.pdf')).toEqual({ fileType: 'pdf', mimeType: 'application/pdf' });
    expect(fileKindFromName('out.DOCX')).toEqual({
      fileType: 'docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    expect(fileKindFromName('photo.jpeg')).toEqual({ fileType: 'jpg', mimeType: 'image/jpeg' });
    expect(fileKindFromName('a.tar.gz')).toEqual({
      fileType: 'gz',
      mimeType: 'application/octet-stream',
    });
    expect(fileKindFromName('no-extension')).toEqual({
      fileType: 'pdf',
      mimeType: 'application/pdf',
    });
  });

  it('stripExtension removes only the final extension', () => {
    expect(stripExtension('scan.pdf')).toBe('scan');
    expect(stripExtension('archive.tar.gz')).toBe('archive.tar');
    expect(stripExtension('noext')).toBe('noext');
  });
});

describe('rowToDocument', () => {
  it('maps snake_case + 0/1 booleans to the domain type', () => {
    const row: DocumentRow = {
      id: 'd1',
      name: 'Doc',
      file_type: 'pdf',
      mime_type: null,
      file_size: 10,
      file_path: 'docs/d1.pdf',
      thumbnail_path: null,
      page_count: null,
      server_id: 's1',
      job_id: null,
      org_id: null,
      source: 'scan',
      folder_id: null,
      favorite: 1,
      pinned: 0,
      archived: 0,
      trashed_at: null,
      last_opened_at: 99,
      synced_at: null,
      last_read_page: 3,
      last_read_offset: null,
      created_at: 1,
      updated_at: 2,
    };
    const doc = rowToDocument(row);
    expect(doc).toMatchObject({
      id: 'd1',
      fileType: 'pdf',
      filePath: 'docs/d1.pdf',
      serverId: 's1',
      favorite: true,
      pinned: false,
      folderId: null,
      lastOpenedAt: 99,
      lastReadPage: 3,
      lastReadOffset: null,
    });
    expect(doc.mimeType).toBeUndefined();
  });
});

describe('schema', () => {
  it('has one migration per version and the expected tables/indexes', () => {
    expect(MIGRATIONS).toHaveLength(LATEST_VERSION);
    const ddl = MIGRATIONS[0];
    for (const table of ['folders', 'documents', 'tags', 'document_tags']) {
      expect(ddl).toContain(`CREATE TABLE ${table}`);
    }
    expect(ddl).toContain('server_id      TEXT UNIQUE');
    // Phase 4: tool outputs save as first-class library rows.
    expect(ddl).toContain("source IN ('scan','import','cloud-download','tool')");
    expect(ddl).toContain('ON DELETE SET NULL');
    expect(ddl).toContain('idx_documents_name');
  });

  it('migration 4 adds backup bookkeeping', () => {
    expect(MIGRATIONS[3]).toContain('ALTER TABLE documents ADD COLUMN synced_at INTEGER');
  });

  it('migration 10 adds duplicate-detection keys, md5 indexed', () => {
    const ddl = MIGRATIONS[9];
    expect(ddl).toContain('ALTER TABLE documents ADD COLUMN content_md5 TEXT');
    expect(ddl).toContain('CREATE INDEX idx_documents_md5 ON documents(content_md5)');
    expect(ddl).toContain('ALTER TABLE document_text ADD COLUMN simhash TEXT');
  });

  it('migration 9 adds AI extractions, cascading and type-indexed', () => {
    const ddl = MIGRATIONS[8];
    expect(ddl).toContain('CREATE TABLE document_extractions');
    expect(ddl).toContain('doc_id       TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE');
    expect(ddl).toContain('idx_extractions_type ON document_extractions(doc_type)');
  });

  it('migration 6 adds annotation drafts', () => {
    const ddl = MIGRATIONS[5];
    expect(ddl).toContain('CREATE TABLE document_annotations');
    expect(ddl).toContain('PRIMARY KEY (doc_id, page)');
    expect(ddl).toContain('ON DELETE CASCADE');
  });

  it('migration 5 adds reading state + bookmarks', () => {
    const ddl = MIGRATIONS[4];
    expect(ddl).toContain('ALTER TABLE documents ADD COLUMN last_read_page INTEGER');
    expect(ddl).toContain('ALTER TABLE documents ADD COLUMN last_read_offset REAL');
    expect(ddl).toContain('CREATE TABLE document_bookmarks');
    expect(ddl).toContain('ON DELETE CASCADE');
    expect(ddl).toContain('idx_bookmarks_doc');
  });

  it('migration 3 adds folder security flags', () => {
    const ddl = MIGRATIONS[2];
    expect(ddl).toContain('ALTER TABLE folders ADD COLUMN locked INTEGER NOT NULL DEFAULT 0');
    expect(ddl).toContain('ALTER TABLE folders ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0');
  });

  it("migration 7 widens text sources with 'text-layer' via a rebuild", () => {
    const ddl = MIGRATIONS[6];
    // SQLite cannot ALTER a CHECK — the create/copy/drop/rename dance.
    expect(ddl).toContain("CHECK (source IN ('ocr','edited','text-layer'))");
    expect(ddl).toContain('INSERT INTO document_text_new SELECT * FROM document_text');
    expect(ddl).toContain('DROP TABLE document_text;');
    expect(ddl).toContain('ALTER TABLE document_text_new RENAME TO document_text');
    // The FTS shadow table is deliberately untouched: content is unchanged.
    expect(ddl).not.toContain('document_text_fts');
  });

  it('migration 2 adds the text store + FTS5 index', () => {
    const ddl = MIGRATIONS[1];
    expect(ddl).toContain('CREATE TABLE document_text');
    expect(ddl).toContain("source     TEXT NOT NULL CHECK (source IN ('ocr','edited'))");
    expect(ddl).toContain('CREATE VIRTUAL TABLE document_text_fts USING fts5');
    // doc_id must be UNINDEXED (metadata column, not searchable content).
    expect(ddl).toContain('doc_id UNINDEXED');
  });
});

describe('ftsMatchExpr', () => {
  it('quotes terms with a prefix wildcard, implicit AND', () => {
    expect(ftsMatchExpr('invoice march')).toBe('"invoice"* "march"*');
  });

  it('neutralizes FTS5 operators and embedded quotes', () => {
    // Operators become quoted literals; quotes are stripped so terms cannot
    // escape their quoting.
    expect(ftsMatchExpr('a OR b')).toBe('"a"* "OR"* "b"*');
    expect(ftsMatchExpr('do"g NEAR(x)')).toBe('"dog"* "NEAR(x)"*');
    expect(ftsMatchExpr('col:val -not')).toBe('"col:val"* "-not"*');
  });

  it('returns empty for unsearchable input', () => {
    expect(ftsMatchExpr('')).toBe('');
    expect(ftsMatchExpr('   ')).toBe('');
    expect(ftsMatchExpr('"" ""')).toBe('');
  });
});

describe('buildTextSearch', () => {
  it('joins FTS to documents, excludes trash/archive, ranks best-first', () => {
    const { sql, params } = buildTextSearch('"invoice"*', 20);
    expect(sql).toBe(
      "SELECT d.*, snippet(document_text_fts, 0, '', '', '…', 12) AS snippet " +
        'FROM document_text_fts JOIN documents d ON d.id = document_text_fts.doc_id ' +
        'WHERE document_text_fts MATCH ? AND d.trashed_at IS NULL AND d.archived = 0 ' +
        `AND ${hiddenExclusion('d.folder_id')} ` +
        'ORDER BY rank LIMIT ?'
    );
    expect(params).toEqual(['"invoice"*', 20]);
  });
});
