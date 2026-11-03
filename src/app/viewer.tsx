import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewToken,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'nativewind';
import { useReducedMotion } from 'react-native-reanimated';
import { Printer, Share2 } from 'lucide-react-native';

import { usePreferences } from '@/context/PreferencesContext';
import { useBookmarks, useDocumentText, useLibraryMutations, useLocalDocument } from '@/hooks/useLibrary';
import { useReadAloud } from '@/hooks/useReadAloud';
import { brightnessControlAvailable, restoreSystemBrightness, setBrightness } from '@/lib/brightness';
import { isFlagEnabled } from '@/lib/flags';
import { ttsRateValue, type Preferences } from '@/lib/preferences';
import { speechAvailable } from '@/lib/speech';
import { readBase64File, toAbsoluteUri } from '@/lib/library/files';
import { buildPageSubsetFile, pageExportBlockReason } from '@/lib/library/pageSubset';
import { shareLocalFile } from '@/lib/download';
import { pageA11yLabel, splitPages } from '@/lib/docSearch';
import { printAvailable, printFile } from '@/lib/printing';
import {
  closePdf,
  openPdf,
  pdfRasterAvailable,
  PdfRasterError,
  probePdfSize,
  releasePage,
  renderPdfPage,
} from '@/lib/pdf/raster';
import { getThumb, peekThumb } from '@/lib/pdf/thumbCache';
import { breakpointFor } from '@/hooks/useBreakpoint';
import { hasNonEmbeddedFonts } from '@/lib/pdf/fonts';
import { WRITER_MAX_BYTES } from '@/lib/pdf/writer';
import { onMemoryWarning } from '@/lib/memoryPressure';
import { enqueue } from '@/lib/toastQueue';
import { resolveViewerTheme, themeBackdrop } from '@/lib/viewerThemes';
import { HUD, useColors, withAlpha } from '@/theme/colors';
import { ActionSheet } from '@/components/ui/ActionSheet';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { PromptModal } from '@/components/ui/PromptModal';
import { Segmented } from '@/components/ui/Segmented';
import { Text } from '@/components/ui/Typography';
import { PageRangeSheet } from '@/components/library/PageRangeSheet';
import { BookmarksSheet } from '@/components/viewer/BookmarksSheet';
import { ReadAloudBar } from '@/components/viewer/ReadAloudBar';
import { ViewerPage } from '@/components/viewer/ViewerPage';
import { ViewerSearchBar } from '@/components/viewer/ViewerSearchBar';
import { ViewerToolbar } from '@/components/viewer/ViewerToolbar';
import { ViewerAiSheet } from '@/components/viewer/ViewerAiSheet';
import { PageOcrButton } from '@/components/viewer/PageOcrButton';
import { aiAvailable } from '@/lib/ai/provider';
import { highlightRectsFor } from '@/lib/pdf/oracle/pageHighlights';
import type { NormalizedRect } from '@/lib/pdf/oracle/oracleMath';
import { ZoomablePage } from '@/components/viewer/ZoomablePage';

/**
 * The reader (Phase 11): virtualized page list over Phase 9's raster module,
 * per-page pinch/double-tap zoom, thumbnail rail, immersive chrome, and page
 * themes (Skia color matrix). Image documents view without the module; PDFs
 * need raster + the onDevicePdfRenderer flag, else this screen degrades to a
 * "reader unavailable" state pointing at the detail screen.
 */

const IMAGE_TYPES = new Set(['jpg', 'jpeg', 'png', 'webp']);
const PAGE_MAX_EDGE = 2048;
const ZOOM_MAX_EDGE = 4096;
const THUMB_EDGE = 240;
/** Rendered-page LRU cap: ~12 bitmaps ≈ tens of MB of cache files, sane. */
const RENDER_CACHE_CAP = 12;
/** Width of the expanded-layout persistent thumbnail rail (Phase 18). */
const PERSISTENT_RAIL_W = 96;
/** Below this window height the bottom thumb rail costs more than it gives
 *  (phone landscape) — DESIGN.md Breakpoints height rule. */
const MIN_RAIL_HEIGHT = 500;
/** Docs already warned about non-embedded fonts this session (Phase 19). */
const fontWarned = new Set<string>();

type Status = 'loading' | 'ready' | 'locked' | 'unavailable' | 'error';

export default function ViewerScreen() {
  const router = useRouter();
  // `page` (0-based) opens at a specific page — AI citation links (Phase 23);
  // without it the reader resumes at the last-read page.
  const { docId, page: pageParam } = useLocalSearchParams<{ docId: string; page?: string }>();
  const colors = useColors();
  const { colorScheme } = useColorScheme();
  const window = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const { prefs, setPref } = usePreferences();
  const doc = useLocalDocument(docId ?? '');
  const mut = useLibraryMutations();

  const [status, setStatus] = useState<Status>('loading');
  const [pageCount, setPageCount] = useState(0);
  /** Page height / width from the probe (or image dims). */
  const [aspect, setAspect] = useState(1.4);
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [rendered, setRendered] = useState<Map<number, string>>(new Map());
  /** Low-res stand-ins for pages whose full render is in flight (Phase 17). */
  const [thumbs, setThumbs] = useState<Map<number, string>>(new Map());
  /** Pages whose render failed — each gets an inline error tile (Phase 19). */
  const [failedPages, setFailedPages] = useState<Set<number>>(new Set());
  /** Bumped by the error-state Retry to re-run the one-shot open effect. */
  const [retryTick, setRetryTick] = useState(0);
  /** One reduced-quality explanation per document, not per page. */
  const softToastRef = useRef(false);
  const [currentPage, setCurrentPage] = useState(0);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [zoomed, setZoomed] = useState(false);
  const [resetTick, setResetTick] = useState(0);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const aiEnabled = aiAvailable() && isFlagEnabled('aiReading');
  const [searchOpen, setSearchOpen] = useState(false);
  const [marksOpen, setMarksOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [rangeMode, setRangeMode] = useState<'share' | 'print'>('share');
  const [flashPage, setFlashPage] = useState<number | null>(null);
  /** Live search parameters while the search bar is open — drives the
   *  on-page highlight rects (Phase 12). Null when idle. */
  const [searchSpec, setSearchSpec] = useState<{
    query: string;
    caseSensitive: boolean;
    wholeWord: boolean;
  } | null>(null);
  /** Oracle-derived highlight rects per page index. Only visible pages are
   *  ever computed; entries are dropped wholesale when the query changes. */
  const [highlights, setHighlights] = useState<Map<number, NormalizedRect[]>>(new Map());
  const highlightTokenRef = useRef(0);
  const [brightnessTier, setBrightnessTier] = useState<'system' | '35' | '65' | '100'>('system');
  const [ttsOpen, setTtsOpen] = useState(false);
  // Session-local read-aloud overrides, seeded from prefs (the brightness
  // pattern) — Settings owns the defaults.
  const [ttsRate, setTtsRate] = useState<Preferences['ttsRate']>(prefs.ttsRate);
  const [ttsVoice, setTtsVoice] = useState(prefs.ttsVoice);

  const listRef = useRef<FlatList<number>>(null);
  const startedRef = useRef(false);
  /** LRU cap, halved for the session after a memory warning (Phase 17). */
  const renderCapRef = useRef(RENDER_CACHE_CAP);
  const touchedRef = useRef(false);
  const inFlightRef = useRef(new Set<number>());
  const lruRef = useRef<number[]>([]);
  const absUriRef = useRef('');
  /** Resume target, captured ONCE at open (later invalidations must not re-jump). */
  const resumeRef = useRef(0);
  const currentPageRef = useRef(0);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const bookmarks = useBookmarks(docId ?? '');
  const docText = useDocumentText(docId ?? '');

  const readAloudEnabled = !!docId && speechAvailable && isFlagEnabled('readAloud');
  const readAloud = useReadAloud({
    content: docText.data?.content ?? null,
    pageCount,
    rate: ttsRateValue(ttsRate),
    voice: ttsVoice,
    // Auto-advance follows its own position; the persistent page border
    // (below) marks the TTS page, so no flash on top of it.
    onPageChange: (page) => jumpTo(page),
  });

  const isPdf = doc.data?.fileType === 'pdf';

  // One-shot open/probe. Image docs need no module; PDFs need raster + flag.
  useEffect(() => {
    if (startedRef.current || doc.isLoading) return;
    startedRef.current = true;
    const t = setTimeout(() => {
      const data = doc.data;
      if (!data || data.trashedAt !== null) {
        setStatus('error');
        return;
      }
      if (!touchedRef.current) {
        touchedRef.current = true;
        mut.touchLastOpened.mutate(data.id);
        const requested = pageParam !== undefined ? parseInt(pageParam, 10) : NaN;
        resumeRef.current = Number.isFinite(requested) && requested >= 0 ? requested : (data.lastReadPage ?? 0);
      }
      const abs = toAbsoluteUri(data.filePath);
      absUriRef.current = abs;
      if (IMAGE_TYPES.has(data.fileType)) {
        Image.getSize(
          abs,
          (w, h) => {
            setAspect(h / Math.max(1, w));
            setImageUri(abs);
            setPageCount(1);
            setStatus('ready');
          },
          () => setStatus('error')
        );
        return;
      }
      if (data.fileType !== 'pdf' || !pdfRasterAvailable || !isFlagEnabled('onDevicePdfRenderer')) {
        setStatus('unavailable');
        return;
      }
      void (async () => {
        try {
          const { pageCount: n } = await openPdf(abs);
          const dims = await probePdfSize(abs);
          setAspect(dims.height / Math.max(1, dims.width));
          setPageCount(n);
          setStatus('ready');
        } catch (e) {
          setStatus(e instanceof PdfRasterError && e.cause2 === 'locked' ? 'locked' : 'error');
        }
      })();
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot on doc load (retryTick re-arms it)
  }, [doc.isLoading, doc.data?.id, retryTick]);

  // Non-embedded font warning (Phase 19): one toast per document, deferred
  // off the render path and size-gated. Rendering substitutes natively and
  // never fails the page — this only explains why text may look off.
  useEffect(() => {
    const data = doc.data;
    if (status !== 'ready' || !isPdf || !data) return;
    if (fontWarned.has(data.id) || data.fileSize > WRITER_MAX_BYTES) return;
    fontWarned.add(data.id);
    const t = setTimeout(() => {
      void readBase64File(data.filePath)
        .then(hasNonEmbeddedFonts)
        .then((missing) => {
          if (missing) enqueue('info', "Some fonts aren't embedded — text is shown with substitutes.");
        })
        .catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per ready doc
  }, [status, isPdf, doc.data?.id]);

  // Low-memory response (Phase 17): keep only the current page ±1, release
  // the rest's files, and halve the LRU cap for the remainder of the session.
  useEffect(
    () =>
      onMemoryWarning(() => {
        renderCapRef.current = Math.max(4, Math.floor(RENDER_CACHE_CAP / 2));
        setThumbs(new Map()); // memory tier was dropped module-side too
        setRendered((prev) => {
          const keep = new Set([currentPageRef.current - 1, currentPageRef.current, currentPageRef.current + 1]);
          const next = new Map<number, string>();
          for (const [page, uri] of prev) {
            if (keep.has(page)) next.set(page, uri);
            else void releasePage(uri);
          }
          lruRef.current = lruRef.current.filter((i) => keep.has(i));
          return next;
        });
      }),
    []
  );

  // Close the native document + restore brightness when leaving.
  useEffect(
    () => () => {
      if (absUriRef.current && isPdf) void closePdf(absUriRef.current);
      if (brightnessControlAvailable) void restoreSystemBrightness();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- unmount only
    []
  );

  // Reading position: debounced while reading, final write on unmount.
  // setLastRead deliberately skips updated_at, so page turns never re-dirty
  // backup state or churn sort orders.
  useEffect(() => {
    currentPageRef.current = currentPage;
    if (!docId || pageCount <= 1 || status !== 'ready') return;
    const t = setTimeout(() => mut.setLastRead.mutate({ docId, page: currentPage }), 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mut is stable per-key mutations
  }, [currentPage, docId, pageCount, status]);
  useEffect(
    () => () => {
      if (docId && currentPageRef.current > 0) {
        mut.setLastRead.mutate({ docId, page: currentPageRef.current });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- unmount only
    []
  );

  // Page announcement (Phase 21): one debounced effect covers every way the
  // page changes — swipe, jump-to-page, search/bookmark jumps (whose only
  // visual feedback is a border flash), read-aloud auto-advance, thumb taps.
  // announceForAccessibility is a no-op without a screen reader; skipped
  // while read-aloud is speaking so the two never talk over each other.
  useEffect(() => {
    if (status !== 'ready' || pageCount <= 1) return;
    if (readAloud.status === 'speaking') return;
    const t = setTimeout(
      () => AccessibilityInfo.announceForAccessibility(`Page ${currentPage + 1} of ${pageCount}`),
      500
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- readAloud.status only gates, never triggers
  }, [currentPage, pageCount, status]);

  // Per-page stored text for the accessibility labels (Phase 21) — the page
  // bitmaps are Skia canvases, opaque to screen readers.
  const pagesText = useMemo(() => splitPages(docText.data?.content ?? ''), [docText.data?.content]);

  const requestRender = useCallback(
    (index: number, maxEdge = PAGE_MAX_EDGE) => {
      if (!absUriRef.current || inFlightRef.current.has(index)) return;
      if (maxEdge === PAGE_MAX_EDGE && rendered.has(index)) return;
      inFlightRef.current.add(index);
      void (async () => {
        try {
          let page;
          try {
            page = await renderPdfPage(absUriRef.current, index, maxEdge);
          } catch (e) {
            // OOM degrade (Phase 19): the Android Canvas "too large bitmap"
            // cliff gets ONE retry at half resolution — and the user is told
            // why the page looks soft, once per document.
            if (e instanceof PdfRasterError && e.cause2 === 'too-large' && maxEdge > 512) {
              page = await renderPdfPage(absUriRef.current, index, Math.round(maxEdge / 2));
              if (!softToastRef.current) {
                softToastRef.current = true;
                enqueue('info', `Page ${index + 1} was rendered at reduced quality to fit in memory.`);
              }
            } else {
              throw e;
            }
          }
          const pageUri = page.uri;
          // A recovered page leaves the failed set (retry path).
          setFailedPages((prev) => {
            if (!prev.has(index)) return prev;
            const next = new Set(prev);
            next.delete(index);
            return next;
          });
          setRendered((prev) => {
            const next = new Map(prev);
            // A zoom re-render replaces this page's file — release the old one.
            const replaced = next.get(index);
            if (replaced && replaced !== pageUri) void releasePage(replaced);
            next.set(index, pageUri);
            lruRef.current = [...lruRef.current.filter((i) => i !== index), index];
            while (lruRef.current.length > renderCapRef.current) {
              const evict = lruRef.current.shift();
              if (evict !== undefined && evict !== index) {
                // Explicit bitmap release (Phase 17): evicted pages are the
                // OLDEST of the window while visible pages are the newest,
                // so the evicted cell is off-window (removeClippedSubviews)
                // and no <Image> still references the file.
                const uri = next.get(evict);
                if (uri) void releasePage(uri);
                next.delete(evict);
              }
            }
            return next;
          });
        } catch {
          // Per-page error tile (Phase 19) — the rest of the document stays
          // usable; the tile's Retry re-requests just this page.
          setFailedPages((prev) => new Set(prev).add(index));
        } finally {
          inFlightRef.current.delete(index);
        }
      })();
    },
    [rendered]
  );

  /** Progressive render (Phase 17): fetch a cached low-res thumb for a page
   *  whose full render hasn't landed — shown by ViewerPage until it does. */
  const requestThumb = useCallback(
    (index: number) => {
      if (!docId || !isPdf || !absUriRef.current) return;
      if (rendered.has(index) || thumbs.has(index)) return;
      void getThumb(absUriRef.current, docId, index, THUMB_EDGE).then((uri) => {
        if (uri) setThumbs((prev) => new Map(prev).set(index, uri));
      });
    },
    [docId, isPdf, rendered, thumbs]
  );

  // FlatList requires a STABLE viewability callback — a useCallback with no
  // deps, reading the latest requestRender through a ref (mirrored in an
  // effect; refs are only read inside the event callback, never in render).
  const requestRenderRef = useRef(requestRender);
  const requestThumbRef = useRef(requestThumb);
  useEffect(() => {
    requestRenderRef.current = requestRender;
    requestThumbRef.current = requestThumb;
  }, [requestRender, requestThumb]);
  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      const visible = viewableItems
        .map((v) => v.index)
        .filter((i): i is number => i !== null && i !== undefined);
      if (visible.length === 0) return;
      const primary = visible[0];
      setCurrentPage((prev) => {
        if (prev !== primary) setResetTick((t) => t + 1); // spring zoom back
        return primary;
      });
      for (const i of visible) {
        requestThumbRef.current(i);
        requestRenderRef.current(i);
      }
      requestRenderRef.current(Math.max(0, primary - 1));
      requestRenderRef.current(primary + 1);
    },
    []
  );

  // On-page search highlights (Phase 12): oracle rects for the current page
  // and its neighbours, recomputed when the query or the page changes.
  // Computed from the ORACLE'S page text — never from the stored blob, whose
  // offsets don't map onto glyph geometry. A cleared query drops everything.
  useEffect(() => {
    const token = ++highlightTokenRef.current;
    const source = doc.data;
    const spec = searchSpec;
    // Deferred a tick per the set-state-in-effect rule (established pattern).
    const t = setTimeout(() => {
      if (!spec || !isPdf || !source) {
        setHighlights((prev) => (prev.size === 0 ? prev : new Map()));
        return;
      }
      const targets = [currentPage, currentPage + 1, currentPage - 1].filter(
        (p) => p >= 0 && p < pageCount
      );
      void (async () => {
        for (const page of targets) {
          const rects = await highlightRectsFor(source, page, spec.query, {
            caseSensitive: spec.caseSensitive,
            wholeWord: spec.wholeWord,
          });
          if (highlightTokenRef.current !== token) return; // stale query/page
          if (rects === null) continue; // oracle unavailable → page-level only
          setHighlights((prev) => {
            const next = new Map(prev);
            next.set(page, rects);
            return next;
          });
        }
      })();
    }, 0);
    return () => clearTimeout(t);
  }, [searchSpec, currentPage, pageCount, isPdf, doc.data]);

  // Resume (Phase 12): one-shot jump to the saved page once the list exists.
  // Page-granular — the offset column is reserved for later precision.
  const resumedRef = useRef(false);
  useEffect(() => {
    if (status !== 'ready' || resumedRef.current) return;
    resumedRef.current = true;
    if (resumeRef.current > 0 && pageCount > 1) {
      const target = Math.min(pageCount - 1, resumeRef.current);
      const t = setTimeout(
        () => listRef.current?.scrollToIndex({ index: target, animated: false }),
        50
      );
      return () => clearTimeout(t);
    }
  }, [status, pageCount]);

  const paged = prefs.viewerMode === 'paged';

  // The layout toggle re-keys the FlatList (fresh virtualization) — without
  // this, switching Continuous ↔ Single page dumped the reader back to page 1.
  const pagedRef = useRef(paged);
  useEffect(() => {
    if (pagedRef.current === paged) return;
    pagedRef.current = paged;
    const t = setTimeout(
      () => listRef.current?.scrollToIndex({ index: currentPageRef.current, animated: false }),
      0
    );
    return () => clearTimeout(t);
  }, [paged]);
  // Master-detail (Phase 18): expanded windows keep a persistent vertical
  // thumbnail rail; compact/medium keep the chrome-toggled bottom rail —
  // hidden entirely when height is scarce (phone landscape, DESIGN.md rule).
  const persistentRail =
    breakpointFor(window.width) === 'expanded' && isPdf && pageCount > 1 && !!docId;
  const contentW = persistentRail ? window.width - PERSISTENT_RAIL_W : window.width;

  // Scroll mode: fit width. Paged mode: fit the whole page in the window.
  const pageW = paged ? Math.min(contentW, window.height / aspect) : contentW;
  const pageH = pageW * aspect;
  const cellW = paged ? contentW : pageW;
  const cellH = paged ? window.height : pageH;

  // 'auto' resolves against the live app scheme (Phase 21) — every render
  // consumer below uses the resolved theme, never the raw preference.
  const viewerTheme = resolveViewerTheme(prefs.viewerTheme, colorScheme);
  const backdropKind = themeBackdrop(viewerTheme);
  const backdropColor =
    backdropKind === 'dark' ? HUD.viewerNight : backdropKind === 'sepia' ? HUD.viewerSepia : colors.background;

  const jumpTo = (page: number) => {
    const clamped = Math.min(pageCount - 1, Math.max(0, page));
    // pageCount < 50 is the perf heuristic; reduce-motion snaps regardless.
    listRef.current?.scrollToIndex({ index: clamped, animated: pageCount < 50 && !reduceMotion });
  };

  /** Jump + briefly outline the target cell (search/bookmark navigation). */
  const jumpAndFlash = (page: number) => {
    const clamped = Math.min(pageCount - 1, Math.max(0, page));
    jumpTo(clamped);
    setFlashPage(clamped);
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setFlashPage(null), 700);
  };

  // Phase 6: share/print a page range from the reader — the one surface that
  // knows which page you are ON, so it offers "This page" as a scope.
  const canBuildRanges = isPdf && !!doc.data && isFlagEnabled('onDevicePdfWriter');

  const openRangeSheet = async (mode: 'share' | 'print') => {
    if (!doc.data) return;
    const blocked = await pageExportBlockReason(doc.data, mode);
    if (blocked) {
      enqueue('info', blocked);
      return;
    }
    setRangeMode(mode);
    setRangeOpen(true);
  };

  const onRangeConfirmed = async (indices: number[]) => {
    const source = doc.data;
    if (!source) return;
    const mode = rangeMode;
    enqueue('info', 'Preparing…');
    // Build and hand-off are separate: build errors carry user-facing messages,
    // while printAsync rejects on dialog-cancel indistinguishably from failure.
    let uri: string;
    try {
      uri = (await buildPageSubsetFile(source, indices)).uri;
    } catch (e) {
      enqueue('error', e instanceof Error ? e.message : "Couldn't prepare those pages");
      return;
    }
    try {
      if (mode === 'print') await printFile(uri);
      else await shareLocalFile(uri);
    } catch {
      // Cancelled, or the OS refused the hand-off — nothing honest to say.
    }
  };

  const currentBookmark = (bookmarks.data ?? []).find((b) => b.page === currentPage);
  const toggleBookmark = () => {
    if (!docId) return;
    if (currentBookmark) {
      mut.deleteBookmark.mutate({ id: currentBookmark.id, docId });
      enqueue('info', 'Bookmark removed');
    } else {
      mut.addBookmark.mutate({ docId, page: currentPage, name: `Page ${currentPage + 1}` });
      enqueue('success', `Bookmarked page ${currentPage + 1}`);
    }
  };

  const closeTts = () => {
    readAloud.stop();
    setTtsOpen(false);
  };

  const applyBrightness = (tier: typeof brightnessTier) => {
    setBrightnessTier(tier);
    if (tier === 'system') void restoreSystemBrightness();
    else void setBrightness(Number(tier) / 100);
  };

  if (status === 'loading' || doc.isLoading) {
    return <View className="flex-1 bg-background" />;
  }

  if (status !== 'ready') {
    const messages: Record<Exclude<Status, 'ready' | 'loading'>, { title: string; message: string }> = {
      // Honest limitation (Phase 19): the on-device renderer cannot open
      // encrypted PDFs at all — this isn't a wrong-password situation.
      locked: {
        title: 'Password-protected PDF',
        message:
          "The on-device reader can't open encrypted PDFs at all — remove the password first, then read it here.",
      },
      unavailable: {
        title: 'Reader unavailable',
        message: 'On-device PDF rendering is not available in this build yet.',
      },
      error: {
        title: "Couldn't open this document",
        message:
          'The file may be corrupt or truncated — or it was moved or deleted. Repair can often rebuild a damaged PDF.',
      },
    };
    const m = messages[status];
    return (
      <View className="flex-1 bg-background">
        <Stack.Screen options={{ headerShown: true, title: '' }} />
        <ErrorState
          title={m.title}
          message={m.message}
          onRetry={
            status === 'error'
              ? () => {
                  // Re-run the one-shot open effect (Phase 19 retry sweep).
                  startedRef.current = false;
                  setStatus('loading');
                  setRetryTick((t) => t + 1);
                }
              : undefined
          }
        />
        <View className="gap-2 px-8 pb-10">
          {status === 'locked' && docId ? (
            <Button
              title="Unlock PDF"
              variant="outline"
              onPress={() =>
                router.replace({ pathname: '/tool/[toolId]', params: { toolId: 'unlock-pdf', docId } })
              }
            />
          ) : null}
          {status === 'error' && docId && isPdf ? (
            <Button
              title="Repair PDF"
              variant="outline"
              onPress={() =>
                router.replace({ pathname: '/tool/[toolId]', params: { toolId: 'repair-pdf', docId } })
              }
            />
          ) : null}
          {docId && status !== 'error' ? (
            <Button
              title="Open details"
              variant="ghost"
              onPress={() => router.replace({ pathname: '/library/[id]', params: { id: docId } })}
            />
          ) : null}
        </View>
      </View>
    );
  }

  const pages = Array.from({ length: pageCount }, (_, i) => i);

  return (
    <View className="flex-1 flex-row" style={{ backgroundColor: backdropColor }}>
      <Stack.Screen options={{ headerShown: false }} />
      <StatusBar hidden={!chromeVisible} />

      {/* Master-detail (Phase 18): persistent vertical rail on expanded —
          always visible, independent of the chrome toggle. */}
      {persistentRail ? (
        <View
          className="border-r pt-14"
          style={{
            width: PERSISTENT_RAIL_W,
            borderColor: colors.border,
            backgroundColor: withAlpha(colors.background, 0.92),
          }}>
          <FlatList
            data={pages}
            keyExtractor={(i) => `r${i}`}
            showsVerticalScrollIndicator={false}
            initialNumToRender={10}
            windowSize={5}
            contentContainerClassName="gap-2 px-2 pb-8 pt-2 items-center"
            renderItem={({ item: index }) => (
              <ThumbCell
                docUri={absUriRef.current}
                docId={docId ?? ''}
                index={index}
                aspect={aspect}
                active={index === currentPage}
                onPress={() => jumpTo(index)}
              />
            )}
          />
        </View>
      ) : null}

      <View className="flex-1">

      <FlatList
        ref={listRef}
        data={pages}
        key={paged ? 'paged' : 'scroll'}
        keyExtractor={(i) => String(i)}
        horizontal={paged}
        pagingEnabled={paged}
        scrollEnabled={!zoomed}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        windowSize={5}
        initialNumToRender={2}
        maxToRenderPerBatch={3}
        removeClippedSubviews
        onScrollBeginDrag={() => setChromeVisible(false)}
        onScrollToIndexFailed={(info) => {
          setTimeout(() => listRef.current?.scrollToIndex({ index: info.index, animated: false }), 250);
        }}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={{ itemVisiblePercentThreshold: 55 }}
        getItemLayout={(_, index) => ({
          length: paged ? contentW : cellH,
          offset: (paged ? contentW : cellH) * index,
          index,
        })}
        renderItem={({ item: index }) => (
          <View
            // The page bitmap is a Skia canvas — opaque to screen readers —
            // so the cell announces the stored text layer (Phase 21).
            accessible
            accessibilityLabel={pageA11yLabel(index, pageCount, pagesText)}
            accessibilityHint={ttsOpen ? 'Double tap to read aloud from this page' : undefined}
            style={{
              width: cellW,
              height: cellH,
              // Flash on search/bookmark jumps; persistent while read-aloud
              // is on this page (the page-level "sentence-follow" highlight).
              ...(flashPage === index ||
              (ttsOpen && readAloud.status !== 'idle' && readAloud.position.page === index)
                ? { borderWidth: 2, borderColor: colors.primary }
                : null),
            }}
            className="items-center justify-center">
            {/* Night theme: inverted paper ≈ the backdrop, so a hairline
                marks the page edge (contrast pinned in viewer.test.ts). */}
            <View
              style={
                backdropKind === 'dark'
                  ? { borderWidth: StyleSheet.hairlineWidth, borderColor: HUD.viewerPageEdge }
                  : undefined
              }>
            <ZoomablePage
              width={pageW}
              height={pageH}
              resetSignal={resetTick}
              onSingleTap={() =>
                ttsOpen ? readAloud.playFrom(index) : setChromeVisible((v) => !v)
              }
              onZoomedChange={setZoomed}
              onZoomSettle={(scale) => {
                if (isPdf && scale > 1.3) {
                  requestRender(index, Math.min(ZOOM_MAX_EDGE, Math.round(PAGE_MAX_EDGE * scale)));
                }
              }}>
              <ViewerPage
                uri={isPdf ? (rendered.get(index) ?? null) : imageUri}
                placeholderUri={isPdf ? (thumbs.get(index) ?? null) : null}
                width={pageW}
                height={pageH}
                theme={viewerTheme}
                failed={failedPages.has(index)}
                onRetry={() => requestRender(index)}
                highlights={highlights.get(index) ?? null}
              />
            </ZoomablePage>
            </View>
          </View>
        )}
      />

      {chromeVisible ? (
        <>
          {/* Header chrome */}
          <View
            className="absolute left-0 right-0 top-0"
            style={{ backgroundColor: withAlpha(colors.background, 0.92) }}>
            <ViewerToolbar
              title={doc.data?.name ?? ''}
              currentPage={currentPage}
              pageCount={pageCount}
              onBack={() => router.back()}
              onJumpToPage={() => setJumpOpen(true)}
              hasDoc={!!docId}
              onToggleSearch={() => setSearchOpen((v) => !v)}
              readAloudEnabled={readAloudEnabled}
              ttsActive={ttsOpen}
              onToggleReadAloud={() => (ttsOpen ? closeTts() : setTtsOpen(true))}
              bookmarked={!!currentBookmark}
              onToggleBookmark={toggleBookmark}
              onOpenBookmarks={() => setMarksOpen(true)}
              canShare={canBuildRanges}
              onShare={() => setExportOpen(true)}
              onOpenDetails={() =>
                docId ? router.push({ pathname: '/library/[id]', params: { id: docId } }) : undefined
              }
              onOpenSettings={() => setSheetOpen(true)}
              onOpenAi={aiEnabled ? () => setAiOpen(true) : undefined}
            />
            {searchOpen && docId ? (
              <ViewerSearchBar
                docId={docId}
                pageCount={pageCount}
                onJump={jumpAndFlash}
                onClose={() => {
                  setSearchOpen(false);
                  setSearchSpec(null);
                }}
                onSpecChange={setSearchSpec}
                highlightsLive={highlights.size > 0}
              />
            ) : null}
          </View>

          {/* Bottom thumbnail rail — compact/medium only (expanded has the
              persistent left rail); hidden when height is scarce (phone
              landscape); the read-aloud dock takes its slot while open */}
          {isPdf && pageCount > 1 && !ttsOpen && !persistentRail && window.height >= MIN_RAIL_HEIGHT ? (
            <View
              className="absolute bottom-0 left-0 right-0 pb-8 pt-2"
              style={{ backgroundColor: withAlpha(colors.background, 0.92) }}>
              <FlatList
                data={pages}
                horizontal
                keyExtractor={(i) => `t${i}`}
                showsHorizontalScrollIndicator={false}
                initialNumToRender={8}
                windowSize={5}
                contentContainerClassName="gap-2 px-3"
                renderItem={({ item: index }) => (
                  <ThumbCell
                    docUri={absUriRef.current}
                    docId={docId ?? ''}
                    index={index}
                    aspect={aspect}
                    active={index === currentPage}
                    onPress={() => jumpTo(index)}
                  />
                )}
              />
            </View>
          ) : null}
        </>
      ) : null}

      {/* Outside the chrome conditional: scrolling must not dismiss the
          transport controls mid-listen. */}
      {ttsOpen && docId ? (
        <ReadAloudBar
          docId={docId}
          hasText={!!docText.data?.content}
          status={readAloud.status}
          position={readAloud.position}
          sentenceCount={readAloud.sentenceCountFor(readAloud.position.page)}
          rate={ttsRate}
          onRateChange={setTtsRate}
          voice={ttsVoice}
          onVoiceChange={setTtsVoice}
          onPlay={() => readAloud.playFrom(currentPage)}
          onPause={readAloud.pause}
          onResume={readAloud.resume}
          onStop={readAloud.stop}
          onClose={closeTts}
        />
      ) : null}

      {doc.data ? (
        <BookmarksSheet
          visible={marksOpen}
          onClose={() => setMarksOpen(false)}
          doc={doc.data}
          onJump={jumpAndFlash}
        />
      ) : null}

      <ActionSheet
        visible={exportOpen}
        onClose={() => setExportOpen(false)}
        title="Share & print"
        actions={[
          { label: 'Share pages…', icon: Share2, onPress: () => void openRangeSheet('share') },
          ...(printAvailable
            ? [{ label: 'Print pages…', icon: Printer, onPress: () => void openRangeSheet('print') }]
            : []),
        ]}
      />
      {rangeOpen && doc.data ? (
        <PageRangeSheet
          visible
          onClose={() => setRangeOpen(false)}
          doc={doc.data}
          currentPage={currentPage}
          pageCountHint={pageCount}
          title={rangeMode === 'print' ? 'Print pages' : 'Share pages'}
          confirmLabel={rangeMode === 'print' ? 'Print' : 'Share'}
          onConfirm={({ indices }) => void onRangeConfirmed(indices)}
        />
      ) : null}

      <PromptModal
        visible={jumpOpen}
        title={`Go to page (1–${pageCount})`}
        initialValue=""
        confirmLabel="Go"
        onCancel={() => setJumpOpen(false)}
        onConfirm={(value) => {
          setJumpOpen(false);
          const n = Number.parseInt(value, 10);
          if (Number.isFinite(n) && n >= 1) jumpTo(n - 1);
        }}
      />

      <BottomSheet visible={sheetOpen} onClose={() => setSheetOpen(false)} title="Reading options">
        {docId && isPdf ? (
          <>
            <Text variant="caption" tone="muted" className="mb-1.5 font-medium">
              Text
            </Text>
            <PageOcrButton docId={docId} pageIndex={currentPage} pageCount={pageCount} />
            <View className="mb-4" />
          </>
        ) : null}
        <Text variant="caption" tone="muted" className="mb-1.5 font-medium">
          Layout
        </Text>
        <Segmented
          value={prefs.viewerMode}
          onChange={(v) => setPref('viewerMode', v)}
          options={[
            { label: 'Continuous', value: 'scroll' },
            { label: 'Single page', value: 'paged' },
          ]}
        />
        <Text variant="caption" tone="muted" className="mb-1.5 mt-4 font-medium">
          Page theme
        </Text>
        <Segmented
          value={prefs.viewerTheme}
          onChange={(v) => setPref('viewerTheme', v)}
          options={[
            { label: 'Auto', value: 'auto' },
            { label: 'Normal', value: 'normal' },
            { label: 'Night', value: 'night' },
            { label: 'Sepia', value: 'sepia' },
          ]}
        />
        {brightnessControlAvailable ? (
          <>
            <Text variant="caption" tone="muted" className="mb-1.5 mt-4 font-medium">
              Brightness (while reading)
            </Text>
            <Segmented
              value={brightnessTier}
              onChange={applyBrightness}
              options={[
                { label: 'System', value: 'system' },
                { label: 'Dim', value: '35' },
                { label: 'Medium', value: '65' },
                { label: 'Bright', value: '100' },
              ]}
            />
          </>
        ) : (
          <Text variant="caption" tone="muted" className="mt-4">
            Brightness control arrives with the next app update.
          </Text>
        )}
        <View className="pb-2" />
      </BottomSheet>
      {docId && aiEnabled ? (
        <ViewerAiSheet
          visible={aiOpen}
          onClose={() => setAiOpen(false)}
          docId={docId}
          currentPage={currentPage}
          onJump={jumpTo}
        />
      ) : null}
      </View>
    </View>
  );
}

/** Lazy thumbnail via the two-tier cache (Phase 17) — before that, every
 *  chrome toggle re-rendered every visible thumb through the native module. */
const ThumbCell = ({
  docUri,
  docId,
  index,
  aspect,
  active,
  onPress,
}: {
  docUri: string;
  docId: string;
  index: number;
  aspect: number;
  active: boolean;
  onPress: () => void;
}) => {
  const colors = useColors();
  // Seeding from the memory tier makes re-mounts (chrome toggles) instant.
  const [uri, setUri] = useState<string | null>(() => peekThumb(docId, index, THUMB_EDGE));
  useEffect(() => {
    if (uri) return;
    let cancelled = false;
    const t = setTimeout(() => {
      void getThumb(docUri, docId, index, THUMB_EDGE).then((thumb) => {
        if (!cancelled && thumb) setUri(thumb);
      });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot fetch per cell
  }, [docUri, docId, index]);

  const w = 72;
  const h = Math.round(w * aspect);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Page ${index + 1}`}
      accessibilityState={{ selected: active }}
      className="items-center">
      <View
        className="overflow-hidden rounded-md"
        style={{
          width: w,
          height: Math.min(h, 110),
          borderWidth: active ? 2 : 1,
          borderColor: active ? colors.primary : colors.border,
          // Pre-load placeholder only (the thumb Image covers it) — a theme
          // token, so the rail isn't a row of white cards in dark/night.
          backgroundColor: colors.card,
        }}>
        {uri ? <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : null}
      </View>
      <Text variant="caption" tone={active ? undefined : 'muted'} className="mt-0.5">
        {index + 1}
      </Text>
    </Pressable>
  );
};
