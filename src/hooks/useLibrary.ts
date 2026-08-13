import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { ApiDocument } from '@/api/documentsApi';
import { importCloudDocument, linkServerDocument, saveScanToLibrary } from '@/lib/library/importers';
import * as store from '@/lib/library/store';
import type { DocumentTextSource, LibraryQuery, LocalDocumentPatch } from '@/lib/library/types';
import type { JobResult } from '@/types';

/**
 * React-query surface over the local library.
 *
 * Every hook sets `networkMode: 'always'` — the client default ('online')
 * PAUSES queries while offline, which would break the local store in exactly
 * the scenario it exists for. SQLite is the persistence; no cache plugin.
 */

const LOCAL = { networkMode: 'always' as const };

export const useLocalLibrary = (query: LibraryQuery, enabled = true) =>
  useQuery({
    queryKey: ['library', 'documents', query],
    queryFn: () => store.listDocuments(query),
    enabled,
    ...LOCAL,
  });

export const useLocalDocument = (id: string) =>
  useQuery({
    queryKey: ['library', 'document', id],
    queryFn: () => store.getDocument(id),
    enabled: id.length > 0,
    ...LOCAL,
  });

export const useDocumentTagIds = (documentId: string) =>
  useQuery({
    queryKey: ['library', 'documentTags', documentId],
    queryFn: () => store.listDocumentTagIds(documentId),
    enabled: documentId.length > 0,
    ...LOCAL,
  });

export const useRecentDocuments = (limit = 10) =>
  useQuery({
    queryKey: ['library', 'recent', limit],
    queryFn: () => store.listRecentDocuments(limit),
    ...LOCAL,
  });

export const useLocalFolders = () =>
  useQuery({ queryKey: ['library', 'folders'], queryFn: () => store.listFolders(), ...LOCAL });

export const useLocalTags = () =>
  useQuery({ queryKey: ['library', 'tags'], queryFn: () => store.listTags(), ...LOCAL });

export const useLibraryStats = () =>
  useQuery({ queryKey: ['library', 'stats'], queryFn: () => store.libraryStats(), ...LOCAL });

export const useDocumentText = (docId: string) =>
  useQuery({
    queryKey: ['library', 'text', docId],
    queryFn: () => store.getDocumentText(docId),
    enabled: docId.length > 0,
    ...LOCAL,
  });

export const useBookmarks = (docId: string) =>
  useQuery({
    queryKey: ['library', 'bookmarks', docId],
    queryFn: () => store.listBookmarks(docId),
    enabled: docId.length > 0,
    ...LOCAL,
  });

/** Pages with unsaved annotation drafts (Phase 15) — the detail badge. */
export const useAnnotatedPageCount = (docId: string) =>
  useQuery({
    queryKey: ['library', 'annotations', docId],
    queryFn: () => store.countAnnotatedPages(docId),
    enabled: docId.length > 0,
    ...LOCAL,
  });

/** FTS5 search over extracted text — the "Found in text" section in Files. */
export const useTextSearch = (q: string, enabled = true) =>
  useQuery({
    queryKey: ['library', 'textSearch', q],
    queryFn: () => store.searchDocumentText(q),
    enabled: enabled && q.trim().length > 0,
    ...LOCAL,
  });

export const useLibraryMutations = () => {
  const qc = useQueryClient();
  // Documents/recent/stats change together on almost every write; folders
  // and tags have their own keys and only invalidate when touched.
  const invalidateDocs = () => {
    void qc.invalidateQueries({ queryKey: ['library', 'documents'] });
    void qc.invalidateQueries({ queryKey: ['library', 'document'] });
    void qc.invalidateQueries({ queryKey: ['library', 'recent'] });
    void qc.invalidateQueries({ queryKey: ['library', 'stats'] });
  };
  const invalidateFolders = () => void qc.invalidateQueries({ queryKey: ['library', 'folders'] });
  const invalidateTags = () => {
    void qc.invalidateQueries({ queryKey: ['library', 'tags'] });
    void qc.invalidateQueries({ queryKey: ['library', 'documentTags'] });
  };

  return {
    update: useMutation({
      mutationFn: ({ id, patch }: { id: string; patch: LocalDocumentPatch }) =>
        store.updateDocument(id, patch),
      onSuccess: invalidateDocs,
      ...LOCAL,
    }),
    duplicate: useMutation({
      mutationFn: (id: string) => store.duplicateDocument(id),
      onSuccess: invalidateDocs,
      ...LOCAL,
    }),
    trash: useMutation({
      mutationFn: (id: string) => store.trashDocument(id),
      onSuccess: invalidateDocs,
      ...LOCAL,
    }),
    restore: useMutation({
      mutationFn: (id: string) => store.restoreDocument(id),
      onSuccess: invalidateDocs,
      ...LOCAL,
    }),
    purge: useMutation({
      mutationFn: (id: string) => store.purgeDocument(id),
      onSuccess: invalidateDocs,
      ...LOCAL,
    }),
    touchLastOpened: useMutation({
      mutationFn: (id: string) => store.touchLastOpened(id),
      onSuccess: () => void qc.invalidateQueries({ queryKey: ['library', 'recent'] }),
      ...LOCAL,
    }),
    createFolder: useMutation({
      mutationFn: ({ name, parentId }: { name: string; parentId: string | null }) =>
        store.createFolder(name, parentId),
      onSuccess: invalidateFolders,
      ...LOCAL,
    }),
    renameFolder: useMutation({
      mutationFn: ({ id, name }: { id: string; name: string }) => store.renameFolder(id, name),
      onSuccess: invalidateFolders,
      ...LOCAL,
    }),
    moveFolder: useMutation({
      mutationFn: ({ id, parentId }: { id: string; parentId: string | null }) =>
        store.moveFolder(id, parentId),
      onSuccess: invalidateFolders,
      ...LOCAL,
    }),
    deleteFolder: useMutation({
      mutationFn: (id: string) => store.deleteFolder(id),
      onSuccess: () => {
        invalidateFolders();
        invalidateDocs(); // contained documents moved
      },
      ...LOCAL,
    }),
    createTag: useMutation({
      mutationFn: ({ name, color }: { name: string; color?: string }) => store.createTag(name, color),
      onSuccess: invalidateTags,
      ...LOCAL,
    }),
    deleteTag: useMutation({
      mutationFn: (id: string) => store.deleteTag(id),
      onSuccess: () => {
        invalidateTags();
        invalidateDocs();
      },
      ...LOCAL,
    }),
    attachTag: useMutation({
      mutationFn: ({ documentId, tagId }: { documentId: string; tagId: string }) =>
        store.attachTag(documentId, tagId),
      onSuccess: invalidateTags,
      ...LOCAL,
    }),
    detachTag: useMutation({
      mutationFn: ({ documentId, tagId }: { documentId: string; tagId: string }) =>
        store.detachTag(documentId, tagId),
      onSuccess: invalidateTags,
      ...LOCAL,
    }),
    saveScan: useMutation({
      mutationFn: ({
        result,
        docName,
        jobId,
        orgId,
      }: {
        result: JobResult;
        docName: string;
        jobId: string;
        orgId?: string;
      }) => saveScanToLibrary(result, docName, { jobId, orgId }),
      onSuccess: invalidateDocs,
      ...LOCAL,
    }),
    importCloud: useMutation({
      mutationFn: ({ doc, downloadUrl, orgId }: { doc: ApiDocument; downloadUrl: string; orgId?: string }) =>
        importCloudDocument(doc, downloadUrl, orgId),
      onSuccess: invalidateDocs,
      ...LOCAL,
    }),
    setFolderFlags: useMutation({
      mutationFn: ({ id, flags }: { id: string; flags: { locked?: boolean; hidden?: boolean } }) =>
        store.setFolderFlags(id, flags),
      onSuccess: () => {
        invalidateFolders();
        invalidateDocs(); // hidden flags change which documents list/count
      },
      ...LOCAL,
    }),
    addBookmark: useMutation({
      mutationFn: ({ docId, page, name }: { docId: string; page: number; name: string }) =>
        store.addBookmark(docId, page, name),
      onSuccess: (_d, vars) =>
        void qc.invalidateQueries({ queryKey: ['library', 'bookmarks', vars.docId] }),
      ...LOCAL,
    }),
    renameBookmark: useMutation({
      mutationFn: ({ id, name }: { id: string; name: string; docId: string }) =>
        store.renameBookmark(id, name),
      onSuccess: (_d, vars) =>
        void qc.invalidateQueries({ queryKey: ['library', 'bookmarks', vars.docId] }),
      ...LOCAL,
    }),
    deleteBookmark: useMutation({
      mutationFn: ({ id }: { id: string; docId: string }) => store.deleteBookmark(id),
      onSuccess: (_d, vars) =>
        void qc.invalidateQueries({ queryKey: ['library', 'bookmarks', vars.docId] }),
      ...LOCAL,
    }),
    discardAnnotations: useMutation({
      mutationFn: (docId: string) => store.deleteDocumentAnnotations(docId),
      onSuccess: (_d, docId) =>
        void qc.invalidateQueries({ queryKey: ['library', 'annotations', docId] }),
      ...LOCAL,
    }),
    setLastRead: useMutation({
      mutationFn: ({ docId, page }: { docId: string; page: number }) =>
        store.setLastRead(docId, page, 0),
      // Cheap on purpose: only recents (the Continue-reading caption) and
      // the single doc key — a full library invalidation per page turn
      // would thrash every list.
      onSuccess: (_d, vars) => {
        void qc.invalidateQueries({ queryKey: ['library', 'recent'] });
        void qc.invalidateQueries({ queryKey: ['library', 'document', vars.docId] });
      },
      ...LOCAL,
    }),
    setText: useMutation({
      mutationFn: ({
        docId,
        content,
        source,
        language,
      }: {
        docId: string;
        content: string;
        source: DocumentTextSource;
        language?: string;
      }) => store.setDocumentText(docId, content, source, language),
      onSuccess: (_data, vars) => {
        void qc.invalidateQueries({ queryKey: ['library', 'text', vars.docId] });
        void qc.invalidateQueries({ queryKey: ['library', 'textSearch'] });
      },
      ...LOCAL,
    }),
  };
};

export { linkServerDocument };
export type { LibraryQuery, LocalDocumentPatch };
