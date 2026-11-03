import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { extractDocument, loadExtraction } from '@/lib/ai/extractRun';
import type { LocalDocument } from '@/lib/library/types';

/** The stored AI extraction for a document (Phase 23 §3) — local, so it
 *  reads offline and with AI switched off. */
export const useExtraction = (docId: string) =>
  useQuery({
    queryKey: ['library', 'extraction', docId],
    queryFn: () => loadExtraction(docId),
    enabled: docId.length > 0,
    staleTime: Infinity,
  });

/** Runs extraction for a document and refreshes its stored result + quota. */
export const useExtractDocument = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (doc: LocalDocument) => extractDocument(doc),
    onSettled: (_r, _e, doc) => {
      void queryClient.invalidateQueries({ queryKey: ['library', 'extraction', doc.id] });
      void queryClient.invalidateQueries({ queryKey: ['ai', 'quota'] });
    },
  });
};
