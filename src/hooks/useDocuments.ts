import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  ApiDocument,
  ApiFolder,
  ApiTag,
  DocumentListParams,
  createFolder,
  createTag,
  deleteDocument,
  deleteFolder,
  deleteTag,
  listDocuments,
  listFolders,
  listTags,
  purgeDocument,
  restoreDocument,
  updateDocument,
} from '@/api/documentsApi';

export const useDocuments = (params: DocumentListParams) =>
  useQuery({
    queryKey: ['documents', params],
    queryFn: () => listDocuments(params),
  });

export const useFolders = (orgId?: string) =>
  useQuery({ queryKey: ['folders', orgId ?? null], queryFn: () => listFolders(orgId) });

export const useTags = (orgId?: string) =>
  useQuery({ queryKey: ['tags', orgId ?? null], queryFn: () => listTags(orgId) });

export const useDocumentMutations = (orgId?: string) => {
  const qc = useQueryClient();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['documents'] });
    qc.invalidateQueries({ queryKey: ['folders'] });
    qc.invalidateQueries({ queryKey: ['tags'] });
  };

  return {
    trash: useMutation({ mutationFn: (id: string) => deleteDocument(id, orgId), onSuccess: invalidate }),
    restore: useMutation({ mutationFn: (id: string) => restoreDocument(id), onSuccess: invalidate }),
    purge: useMutation({ mutationFn: (id: string) => purgeDocument(id), onSuccess: invalidate }),
    rename: useMutation({
      mutationFn: ({ id, name }: { id: string; name: string }) => updateDocument(id, { name }, orgId),
      onSuccess: invalidate,
    }),
    addFolder: useMutation({ mutationFn: (name: string) => createFolder(name, undefined, orgId), onSuccess: invalidate }),
    removeFolder: useMutation({ mutationFn: (id: string) => deleteFolder(id, orgId), onSuccess: invalidate }),
    addTag: useMutation({
      mutationFn: ({ name, color }: { name: string; color?: string }) => createTag(name, color, orgId),
      onSuccess: invalidate,
    }),
    removeTag: useMutation({ mutationFn: (id: string) => deleteTag(id, orgId), onSuccess: invalidate }),
  };
};

export type { ApiDocument, ApiFolder, ApiTag };
