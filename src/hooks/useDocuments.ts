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
  getDocument,
  listDocuments,
  listFolders,
  listTags,
  purgeDocument,
  restoreDocument,
  updateDocument,
} from '@/api/documentsApi';

export const useDocuments = (params: DocumentListParams, enabled = true) =>
  useQuery({
    queryKey: ['documents', params],
    queryFn: () => listDocuments(params),
    enabled,
  });

export const useDocument = (id: string, orgId?: string, enabled = true) =>
  useQuery({
    queryKey: ['document', id, orgId ?? null],
    queryFn: () => getDocument(id, orgId),
    enabled: enabled && id.length > 0,
  });

export const useFolders = (orgId?: string, enabled = true) =>
  useQuery({ queryKey: ['folders', orgId ?? null], queryFn: () => listFolders(orgId), enabled });

export const useTags = (orgId?: string, enabled = true) =>
  useQuery({ queryKey: ['tags', orgId ?? null], queryFn: () => listTags(orgId), enabled });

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
