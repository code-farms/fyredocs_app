import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

import type { LocalDocument } from '@/lib/library/types';
import type { Annotation } from '@/lib/annotate/model';

/**
 * Shared state for one annotate session (Phase 7). Deliberately THIN: the
 * screens own the heavy lifting (page rendering jobs, saving) because those
 * need hooks; this context only carries what index ↔ page screens share.
 * Scoped by annotate/_layout.tsx exactly like ScanSessionProvider — torn
 * down when the user leaves, so state never leaks across documents.
 */

interface AnnotateSessionValue {
  doc: LocalDocument | null;
  setDoc: (doc: LocalDocument | null) => void;
  /** Page images (cache/library uris), index = page - 1. */
  pageUris: string[];
  setPageUris: (uris: string[]) => void;
  /** Committed annotations per page index. */
  annotations: Record<number, Annotation[]>;
  setPageAnnotations: (page: number, list: Annotation[]) => void;
  annotatedPageCount: number;
  clear: () => void;
}

const AnnotateSessionContext = createContext<AnnotateSessionValue | null>(null);

export const AnnotateSessionProvider = ({ children }: { children: ReactNode }) => {
  const [doc, setDoc] = useState<LocalDocument | null>(null);
  const [pageUris, setPageUris] = useState<string[]>([]);
  const [annotations, setAnnotations] = useState<Record<number, Annotation[]>>({});

  const setPageAnnotations = useCallback((page: number, list: Annotation[]) => {
    setAnnotations((prev) => ({ ...prev, [page]: list }));
  }, []);

  const clear = useCallback(() => {
    setDoc(null);
    setPageUris([]);
    setAnnotations({});
  }, []);

  const annotatedPageCount = useMemo(
    () => Object.values(annotations).filter((list) => list.length > 0).length,
    [annotations]
  );

  const value = useMemo(
    () => ({
      doc,
      setDoc,
      pageUris,
      setPageUris,
      annotations,
      setPageAnnotations,
      annotatedPageCount,
      clear,
    }),
    [doc, pageUris, annotations, setPageAnnotations, annotatedPageCount, clear]
  );

  return <AnnotateSessionContext.Provider value={value}>{children}</AnnotateSessionContext.Provider>;
};

export const useAnnotateSession = (): AnnotateSessionValue => {
  const ctx = useContext(AnnotateSessionContext);
  if (!ctx) throw new Error('useAnnotateSession must be used within an AnnotateSessionProvider');
  return ctx;
};
