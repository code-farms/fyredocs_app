import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { savePageDraft } from '@/lib/annotate/drafts';
import type { Annotation } from '@/lib/annotate/model';
import type { LocalDocument } from '@/lib/library/types';

/**
 * Shared state for one annotate session (Phase 7). Deliberately THIN: the
 * screens own the heavy lifting (page rendering jobs, saving) because those
 * need hooks; this context only carries what index ↔ page screens share.
 * Scoped by annotate/_layout.tsx exactly like ScanSessionProvider.
 *
 * Since Phase 15 the session persists: every commit debounce-writes the
 * page's annotations to `document_annotations` (time-based trailing — the
 * select-move path commits per PAN EVENT, so a change-count debounce would
 * fire hundreds of times per drag), with flushes on background, unmount,
 * and explicitly before saves. Leaving the flow keeps drafts; `reset()`
 * only clears memory. Draft rows never bump documents.updated_at.
 */

const DRAFT_DEBOUNCE_MS = 800;

interface AnnotateSessionValue {
  doc: LocalDocument | null;
  setDoc: (doc: LocalDocument | null) => void;
  /** Page images (cache/library uris), index = page - 1. */
  pageUris: string[];
  setPageUris: (uris: string[]) => void;
  /** Replaces ONE page's image — the zoom-settle re-render swaps in a sharper
   *  bitmap without disturbing the other pages (or their in-flight loads). */
  setPageUri: (page: number, uri: string) => void;
  /** Committed annotations per page index. */
  annotations: Record<number, Annotation[]>;
  setPageAnnotations: (page: number, list: Annotation[]) => void;
  /** Wholesale hydration (drafts / re-opened PDF / import). Does NOT mark
   *  pages dirty — hydrating must not create draft rows by itself. */
  seedAnnotations: (map: Record<number, Annotation[]>, markDirty?: boolean) => void;
  annotatedPageCount: number;
  /** Writes every dirty page's draft now (save paths call this first). */
  flushDrafts: () => Promise<void>;
  /** Clears the in-memory session WITHOUT flushing — drafts on disk stay
   *  (or were just deleted by a completed save/discard). */
  reset: () => void;
}

const AnnotateSessionContext = createContext<AnnotateSessionValue | null>(null);

export const AnnotateSessionProvider = ({ children }: { children: ReactNode }) => {
  const queryClient = useQueryClient();
  const [doc, setDocState] = useState<LocalDocument | null>(null);
  const [pageUris, setPageUris] = useState<string[]>([]);
  const [annotations, setAnnotations] = useState<Record<number, Annotation[]>>({});

  const docIdRef = useRef<string | null>(null);
  const annotationsRef = useRef<Record<number, Annotation[]>>({});
  const dirtyPagesRef = useRef(new Set<number>());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setDoc = useCallback((next: LocalDocument | null) => {
    docIdRef.current = next?.id ?? null;
    setDocState(next);
  }, []);

  const flushDrafts = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const docId = docIdRef.current;
    if (!docId || dirtyPagesRef.current.size === 0) return;
    const pages = [...dirtyPagesRef.current];
    dirtyPagesRef.current.clear();
    for (const page of pages) {
      try {
        await savePageDraft(docId, page, annotationsRef.current[page] ?? []);
      } catch {
        // A failed draft write must never break editing; the next commit
        // re-dirties the page and retries.
        dirtyPagesRef.current.add(page);
      }
    }
    void queryClient.invalidateQueries({ queryKey: ['library', 'annotations', docId] });
  }, [queryClient]);

  const armTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void flushDrafts();
    }, DRAFT_DEBOUNCE_MS);
  }, [flushDrafts]);

  const setPageAnnotations = useCallback(
    (page: number, list: Annotation[]) => {
      setAnnotations((prev) => {
        const next = { ...prev, [page]: list };
        annotationsRef.current = next;
        return next;
      });
      dirtyPagesRef.current.add(page);
      armTimer();
    },
    [armTimer]
  );

  const seedAnnotations = useCallback(
    (map: Record<number, Annotation[]>, markDirty = false) => {
      annotationsRef.current = map;
      setAnnotations(map);
      if (markDirty) {
        for (const key of Object.keys(map)) dirtyPagesRef.current.add(Number(key));
        armTimer();
      }
    },
    [armTimer]
  );

  const reset = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const docId = docIdRef.current;
    dirtyPagesRef.current.clear();
    docIdRef.current = null;
    annotationsRef.current = {};
    setDocState(null);
    setPageUris([]);
    setAnnotations({});
    if (docId) {
      void queryClient.invalidateQueries({ queryKey: ['library', 'annotations', docId] });
    }
  }, [queryClient]);

  // Backgrounding must not lose up-to-800ms of markup — flush immediately.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background' || state === 'inactive') void flushDrafts();
    });
    return () => sub.remove();
  }, [flushDrafts]);

  // Leaving the flow (provider teardown) persists whatever is pending —
  // best-effort; the background flush above covers process death.
  useEffect(
    () => () => {
      void flushDrafts();
    },
    [flushDrafts]
  );

  const annotatedPageCount = useMemo(
    () => Object.values(annotations).filter((list) => list.length > 0).length,
    [annotations]
  );

  const setPageUri = useCallback((page: number, uri: string) => {
    setPageUris((prev) => {
      if (page < 0 || page >= prev.length || prev[page] === uri) return prev;
      const next = [...prev];
      next[page] = uri;
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({
      doc,
      setDoc,
      pageUris,
      setPageUris,
      setPageUri,
      annotations,
      setPageAnnotations,
      seedAnnotations,
      annotatedPageCount,
      flushDrafts,
      reset,
    }),
    [
      doc,
      setDoc,
      pageUris,
      setPageUri,
      annotations,
      setPageAnnotations,
      seedAnnotations,
      annotatedPageCount,
      flushDrafts,
      reset,
    ]
  );

  return <AnnotateSessionContext.Provider value={value}>{children}</AnnotateSessionContext.Provider>;
};

export const useAnnotateSession = (): AnnotateSessionValue => {
  const ctx = useContext(AnnotateSessionContext);
  if (!ctx) throw new Error('useAnnotateSession must be used within an AnnotateSessionProvider');
  return ctx;
};
