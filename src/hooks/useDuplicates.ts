import { useQuery } from '@tanstack/react-query';

import { findDuplicates } from '@/lib/library/store';

/** Duplicates of a library document (Phase 23 §3). Under the 'library'
 *  key prefix, so every library write that invalidates documents (import,
 *  trash, text extraction) refreshes it too. */
export const useDuplicates = (docId: string) =>
  useQuery({
    queryKey: ['library', 'duplicates', docId],
    queryFn: () => findDuplicates(docId),
    enabled: docId.length > 0,
  });
