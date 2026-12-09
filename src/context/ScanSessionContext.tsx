import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system/legacy';

import { PickedFile } from '@/types';
import { initUpload, putPart, completeUpload, readFileBlob, refreshPartUrls } from '@/api/uploadClient';
import { suggestAutoRotation } from '@/lib/scanner/autoRotate';
import { detectEdges } from '@/lib/scanner/detect';
import {
  computeAutoParams,
  exportFilteredJpeg,
  makeBlankPageJpeg,
  skiaAvailable,
} from '@/lib/scanner/enhanceEngine';
import {
  AutoEnhanceParams,
  PageEnhancement,
  defaultEnhancement,
  isNeutralEnhancement,
} from '@/lib/scanner/filters';
import { captureJpegQuality, getPreferences } from '@/lib/preferences';
import { reconcileSnapshot, takeSnapshot, type PagesSnapshot } from '@/lib/scanner/pagesHistory';
import { DocSize, Quad, classifyDocSize } from '@/lib/scanner/quad';
import type { EdgeMids } from '@/lib/scanner/curve';

/**
 * In-memory state for one scanning session. Each captured page eagerly
 * uploads its full-res photo (needed for the job anyway) and then runs
 * background edge detection against that upload, so by the time the user
 * reaches review/crop the suggestions are usually ready.
 */

export type PageUploadStatus = 'pending' | 'uploading' | 'uploaded' | 'failed';

export interface ScanPage {
  /** Stable local id. */
  id: string;
  /** Local file:// URI (EXIF orientation baked in). */
  uri: string;
  width: number;
  height: number;
  fileName: string;
  fileSize: number;
  uploadStatus: PageUploadStatus;
  uploadId?: string;
  /** Corners suggested by backend detection (normalized). */
  detected?: Quad;
  confidence?: number;
  /** User-adjusted corners (normalized); undefined = use detected/none. */
  corners?: Quad;
  /** Curved crop the user set in crop (Phase 23 §4); null = explicitly flat;
   *  undefined = follow detection's suggestion (see pageMids). */
  edgeMids?: EdgeMids | null;
  /** Detection's curved-crop suggestion for the DETECTED quad. */
  suggestedMids?: EdgeMids;
  /** Detection's largest edge bow (0 = flat). */
  curvature?: number;
  /** Whether this page arrived pre-cropped from the native scanner. */
  preCropped?: boolean;
  rotation: 0 | 90 | 180 | 270;
  detectedSize: DocSize;
  /** On-device filter state (Skia builds only; undefined in Expo Go). */
  enhancement?: PageEnhancement;
  /** Histogram parameters backing the Auto filter, computed per page. */
  autoParams?: AutoEnhanceParams;
  /** Baked (filtered) JPEG in the cache dir, when the enhancement isn't neutral. */
  enhancedUri?: string;
  /** Upload of the baked JPEG — submitted to the job instead of uploadId. */
  enhancedUploadId?: string;
  enhancedUploadStatus?: PageUploadStatus;
}

export interface AddCaptureOptions {
  preCropped?: boolean;
  width?: number;
  height?: number;
  /**
   * Corners detected live on-device at capture time (normalized, upright
   * space — the same grid as the EXIF-baked pixels). Seeds the page's
   * suggestion instantly and offline; the backend detection that follows only
   * overwrites it when it is more confident.
   */
  liveQuad?: { quad: Quad; confidence: number };
}

interface ScanSessionValue {
  pages: ScanPage[];
  /** Bakes EXIF, registers the page, kicks off upload + detection. */
  addCapture: (uri: string, opts?: AddCaptureOptions) => Promise<void>;
  removePage: (id: string) => void;
  movePage: (id: string, direction: -1 | 1) => void;
  /** Drag-reorder: moves the page at `from` to `to` (splice semantics). */
  reorderPages: (from: number, to: number) => void;
  /** Quick 90° step; positive = clockwise. */
  rotatePage: (id: string, delta: 90 | -90) => void;
  /** Toggles the horizontal-mirror bake (Skia builds only). */
  flipPage: (id: string) => void;
  /** Inserts a copy after the original — same uploads, no re-upload. */
  duplicatePage: (id: string) => void;
  /** Appends a white A4 page (Skia builds only). */
  addBlankPage: () => Promise<void>;
  /** History-pushing commit for crop-screen edits. */
  applyCrop: (id: string, patch: Pick<ScanPage, 'corners' | 'rotation' | 'detectedSize' | 'edgeMids'>) => void;
  updatePage: (id: string, patch: Partial<ScanPage>) => void;
  retryUpload: (id: string) => void;
  /** Sets a page's enhancement and re-bakes/re-uploads it in the background. */
  applyEnhancement: (id: string, enhancement: PageEnhancement) => void;
  /** Applies one enhancement to every page (bakes run sequentially). */
  applyEnhancementToAll: (enhancement: PageEnhancement) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** When set, the next capture REPLACES this page instead of appending. */
  replaceTargetId: string | null;
  setReplaceTarget: (id: string | null) => void;
  clear: () => void;
}

const ScanSessionContext = createContext<ScanSessionValue | undefined>(undefined);

let pageCounter = 0;

/** Upper bound for one page's bake + upload before it falls back to the original. */
export const ENHANCE_BAKE_TIMEOUT_MS = 90_000;

const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });

export const ScanSessionProvider = ({ children }: { children: ReactNode }) => {
  const [pages, setPages] = useState<ScanPage[]>([]);
  // Latest-pages mirror for async work (uploads, bakes, retries) that must
  // read current state without re-creating callbacks. Written post-commit —
  // refs must not be written during render — which is safe here because every
  // reader runs from async/event contexts, never mid-render.
  const pagesRef = useRef(pages);
  useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);

  // ── Undo/redo + deferred file lifetime ─────────────────────────────────────
  //
  // History snapshots capture USER INTENT only (see pagesHistory.ts) and
  // restore against live objects, so background uploads/bakes are never
  // rolled back. Deleted/replaced pages park in the graveyard — their files
  // stay on disk so undo can resurrect them; clear() is the single point
  // that actually deletes bytes.
  const graveyardRef = useRef(new Map<string, ScanPage>());
  const pastRef = useRef<PagesSnapshot[]>([]);
  const futureRef = useRef<PagesSnapshot[]>([]);
  // Extra session-created files (blank pages) that clear() must delete.
  const sessionFilesRef = useRef(new Set<string>());
  // Stack depths published as state: canUndo/canRedo must not read the
  // refs during render, so every ref mutation ends with syncHistDepth().
  const [histDepth, setHistDepth] = useState({ past: 0, future: 0 });
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);
  const replaceTargetRef = useRef<string | null>(null);

  const MAX_HISTORY = 25;

  const syncHistDepth = useCallback(() => {
    setHistDepth({ past: pastRef.current.length, future: futureRef.current.length });
  }, []);

  /** Push CURRENT state onto the past stack. Call from handler bodies only
   *  (never inside a setState updater — StrictMode double-invokes those). */
  const pushHistory = useCallback(() => {
    pastRef.current.push(takeSnapshot(pagesRef.current));
    if (pastRef.current.length > MAX_HISTORY) pastRef.current.shift();
    futureRef.current = [];
    syncHistDepth();
  }, [syncHistDepth]);

  const updatePage = useCallback((id: string, patch: Partial<ScanPage>) => {
    setPages((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }, []);

  // Multipart upload of one local file; shared by the original capture and
  // the baked (filtered) variant so both take the identical presigned path.
  const uploadFile = useCallback(async (uri: string, name: string, size: number): Promise<string> => {
    const file: PickedFile = { uri, name, size, mimeType: 'image/jpeg' };
    const init = await initUpload(file);
    const blob = await readFileBlob(uri);
    const partSize = init.partSize > 0 ? init.partSize : blob.size;

    const etags: { partNumber: number; etag: string }[] = [];
    for (let partNumber = 1; partNumber <= Math.max(1, init.totalParts); partNumber += 1) {
      const start = (partNumber - 1) * partSize;
      const chunk = blob.size > partSize ? blob.slice(start, Math.min(start + partSize, blob.size)) : blob;
      let url = init.parts.find((p) => p.partNumber === partNumber)?.url;
      if (!url) {
        const refreshed = await refreshPartUrls(init.uploadId, [partNumber]);
        url = refreshed.parts.find((p) => p.partNumber === partNumber)?.url;
      }
      if (!url) throw new Error('Missing presigned URL for part.');
      const etag = await putPart(url, chunk);
      etags.push({ partNumber, etag });
    }
    await completeUpload(init.uploadId, etags);
    return init.uploadId;
  }, []);

  const uploadAndDetect = useCallback(
    async (page: ScanPage) => {
      updatePage(page.id, { uploadStatus: 'uploading' });
      try {
        const uploadId = await uploadFile(page.uri, page.fileName, page.fileSize);
        updatePage(page.id, { uploadStatus: 'uploaded', uploadId });

        // Pre-cropped pages (native scanner) skip detection — they are
        // already perspective-corrected.
        if (!page.preCropped) {
          const result = await detectEdges(uploadId);
          // The page may already carry a capture-time on-device detection;
          // the backend result is a refinement, not an authority — it only
          // replaces the seed when it is more confident.
          if (result.confidence > (page.confidence ?? 0)) {
            const w = result.width || page.width;
            const h = result.height || page.height;
            const size = classifyDocSize(result.corners, w, h);
            // Auto rotation only ever fills in a still-untouched 0 — a value
            // the user (or the capture-time seed) already set stays put. Read
            // the CURRENT rotation, not the snapshot captured at creation:
            // the user may have rotated in crop while the upload ran.
            const current = pagesRef.current.find((p) => p.id === page.id);
            const rotation =
              current && current.rotation === 0 ? suggestAutoRotation(result.corners, w, h) : undefined;
            updatePage(page.id, {
              detected: result.corners,
              confidence: result.confidence,
              detectedSize: size,
              suggestedMids: result.edgeMids,
              curvature: result.curvature ?? 0,
              ...(rotation ? { rotation } : {}),
            });
          }
        }
      } catch {
        updatePage(page.id, { uploadStatus: 'failed' });
      }
    },
    [updatePage, uploadFile]
  );

  // Bakes run strictly one at a time: a full-res decode + offscreen render
  // peaks around ~100MB, and two in flight would double that on exactly the
  // low-end devices that can least afford it.
  const bakeQueueRef = useRef<Promise<void>>(Promise.resolve());
  // Latest requested enhancement per page, written synchronously when a bake
  // is scheduled. Supersede checks read THIS, not pagesRef: pagesRef only
  // syncs after React commits, and a bake on an idle queue runs before that —
  // it would see the old enhancement, skip itself as "superseded" and leave
  // the page stuck on 'pending' forever.
  const bakeIntentRef = useRef(new Map<string, string>());

  /**
   * Bakes `enhancement` into a JPEG for the page and uploads it. Explicit
   * enhancement/autoParams arguments (rather than reading page state inside)
   * make the bake immune to the setState propagation delay of the update that
   * scheduled it. A bake that finishes after the user changed settings again
   * is discarded — the newer applyEnhancement queued its own bake.
   */
  const bakeAndUpload = useCallback(
    (id: string, enhancement: PageEnhancement, autoParams?: AutoEnhanceParams) => {
      if (!skiaAvailable) return;
      if (isNeutralEnhancement(enhancement)) {
        bakeIntentRef.current.delete(id);
        updatePage(id, {
          enhancedUri: undefined,
          enhancedUploadId: undefined,
          enhancedUploadStatus: undefined,
        });
        return;
      }
      const intent = JSON.stringify(enhancement);
      bakeIntentRef.current.set(id, intent);
      const isCurrent = () => bakeIntentRef.current.get(id) === intent;
      updatePage(id, { enhancedUploadStatus: 'pending' });
      bakeQueueRef.current = bakeQueueRef.current.then(async () => {
        // A newer bake for this page owns its status from here on.
        if (!isCurrent()) return;
        try {
          let page = pagesRef.current.find((p) => p.id === id);
          if (!page) {
            // Possibly not committed yet (pagesRef syncs post-commit) — yield once.
            await new Promise((r) => setTimeout(r, 0));
            page = pagesRef.current.find((p) => p.id === id);
          }
          if (!page) throw new Error('page not found');
          const source = page;
          // A hung decode/encode or a stalled upload must not freeze the
          // serial queue (and every later page) on "Enhancing…" forever.
          const uploadId = await withTimeout(
            (async () => {
              const baked = await exportFilteredJpeg(id, source.uri, enhancement, autoParams ?? source.autoParams);
              if (!baked) throw new Error('bake failed');
              if (isCurrent()) updatePage(id, { enhancedUri: baked.uri, enhancedUploadStatus: 'uploading' });
              return uploadFile(baked.uri, `enhanced_${source.fileName}`, baked.size);
            })(),
            ENHANCE_BAKE_TIMEOUT_MS
          );
          if (isCurrent()) {
            updatePage(id, { enhancedUploadId: uploadId, enhancedUploadStatus: 'uploaded' });
          }
        } catch (e) {
          if (!isCurrent()) return;
          console.warn('[scanner] enhance bake failed — page falls back to original', e);
          // 'failed' means "use the original upload", never "block the scan".
          updatePage(id, { enhancedUploadStatus: 'failed' });
        }
      });
    },
    [updatePage, uploadFile]
  );

  const applyEnhancement = useCallback(
    (id: string, enhancement: PageEnhancement) => {
      pushHistory();
      updatePage(id, {
        enhancement,
        enhancedUri: undefined,
        enhancedUploadId: undefined,
        enhancedUploadStatus: undefined,
      });
      bakeAndUpload(id, enhancement);
    },
    [pushHistory, updatePage, bakeAndUpload]
  );

  const applyEnhancementToAll = useCallback(
    (enhancement: PageEnhancement) => {
      pushHistory();
      const ids = pagesRef.current.map((p) => p.id);
      setPages((prev) =>
        prev.map((p) => ({
          ...p,
          enhancement,
          enhancedUri: undefined,
          enhancedUploadId: undefined,
          enhancedUploadStatus: undefined,
        }))
      );
      ids.forEach((id) => bakeAndUpload(id, enhancement));
    },
    [pushHistory, bakeAndUpload]
  );

  // ── Undo / redo ────────────────────────────────────────────────────────────

  /** Restores a snapshot: reconciles intent against live/graveyard pages,
   *  updates the graveyard membership, and re-bakes what changed. */
  const applySnapshot = useCallback(
    (snap: PagesSnapshot) => {
      const { next, buried, resurrected, rebakeIds } = reconcileSnapshot(
        snap,
        pagesRef.current,
        graveyardRef.current
      );
      for (const page of buried) graveyardRef.current.set(page.id, page);
      for (const page of resurrected) graveyardRef.current.delete(page.id);
      setPages(next);
      for (const id of rebakeIds) {
        const restored = next.find((p) => p.id === id);
        if (restored?.enhancement) {
          updatePage(id, {
            enhancedUri: undefined,
            enhancedUploadId: undefined,
            enhancedUploadStatus: undefined,
          });
          bakeAndUpload(id, restored.enhancement, restored.autoParams);
        }
      }
    },
    [updatePage, bakeAndUpload]
  );

  const undo = useCallback(() => {
    const snap = pastRef.current.pop();
    if (!snap) return;
    futureRef.current.push(takeSnapshot(pagesRef.current));
    applySnapshot(snap);
    syncHistDepth();
  }, [applySnapshot, syncHistDepth]);

  const redo = useCallback(() => {
    const snap = futureRef.current.pop();
    if (!snap) return;
    pastRef.current.push(takeSnapshot(pagesRef.current));
    applySnapshot(snap);
    syncHistDepth();
  }, [applySnapshot, syncHistDepth]);

  // ── Page-editor operations ─────────────────────────────────────────────────

  const reorderPages = useCallback(
    (from: number, to: number) => {
      const count = pagesRef.current.length;
      if (from === to || from < 0 || to < 0 || from >= count || to >= count) return;
      pushHistory();
      setPages((prev) => {
        const next = [...prev];
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved);
        return next;
      });
    },
    [pushHistory]
  );

  const rotatePage = useCallback(
    (id: string, delta: 90 | -90) => {
      const page = pagesRef.current.find((p) => p.id === id);
      if (!page) return;
      pushHistory();
      const rotation = (((page.rotation + delta) % 360) + 360) % 360;
      updatePage(id, { rotation: rotation as ScanPage['rotation'] });
    },
    [pushHistory, updatePage]
  );

  const flipPage = useCallback(
    (id: string) => {
      const page = pagesRef.current.find((p) => p.id === id);
      if (!page || !skiaAvailable) return;
      const enhancement = { ...(page.enhancement ?? defaultEnhancement()), flipH: !(page.enhancement?.flipH ?? false) };
      applyEnhancement(id, enhancement); // pushes history itself
    },
    [applyEnhancement]
  );

  const duplicatePage = useCallback(
    (id: string) => {
      const index = pagesRef.current.findIndex((p) => p.id === id);
      if (index < 0) return;
      pushHistory();
      pageCounter += 1;
      const copyId = `scan-${Date.now()}-${pageCounter}`;
      setPages((prev) => {
        const source = prev.find((p) => p.id === id);
        if (!source) return prev;
        // Same uri/uploadId/enhancedUploadId on purpose: the backend accepts
        // repeated uploadIds in a job, so a duplicate costs nothing. Files
        // are shared — clear() dedupes deletions by uri.
        const copy: ScanPage = { ...source, id: copyId };
        const next = [...prev];
        next.splice(index + 1, 0, copy);
        return next;
      });
    },
    [pushHistory]
  );

  const applyCrop = useCallback(
    (id: string, patch: Pick<ScanPage, 'corners' | 'rotation' | 'detectedSize' | 'edgeMids'>) => {
      pushHistory();
      updatePage(id, patch);
    },
    [pushHistory, updatePage]
  );

  const setReplaceTarget = useCallback((id: string | null) => {
    replaceTargetRef.current = id;
    setReplaceTargetId(id);
  }, []);

  const addCapture = useCallback(
    async (uri: string, opts: AddCaptureOptions = {}) => {
      // Bake EXIF orientation into pixels: backend corners are relative to the
      // decoded pixel grid (Go ignores EXIF), so a re-encode keeps app and
      // backend consistent. The bake is best-effort — if it throws, fall back
      // to the raw capture so a photo is never lost.
      let finalUri = uri;
      let width = opts.width ?? 0;
      let height = opts.height ?? 0;
      try {
        const ctx = ImageManipulator.manipulate(uri);
        const rendered = await ctx.renderAsync();
        const saved = await rendered.saveAsync({
          format: SaveFormat.JPEG,
          compress: captureJpegQuality(getPreferences().cameraQuality),
        });
        finalUri = saved.uri;
        width = saved.width;
        height = saved.height;
      } catch (e) {
        console.warn('[scanner] EXIF bake failed, using raw capture', e);
      }

      pageCounter += 1;
      const id = `scan-${Date.now()}-${pageCounter}`;
      const fileName = `scan_${pageCounter}.jpg`;

      // File size for upload metadata via the legacy FS API (avoids the slow /
      // fragile fetch().blob() base64 path on Android).
      let fileSize = 0;
      try {
        const info = await FileSystem.getInfoAsync(finalUri);
        if (info.exists && typeof info.size === 'number') fileSize = info.size;
      } catch (e) {
        console.warn('[scanner] getInfoAsync failed', e);
      }

      // Seed the suggestion from the capture-time on-device detection so
      // crop/review work instantly and offline; the backend pass in
      // uploadAndDetect refines it later if it does better.
      const seed = opts.liveQuad && opts.liveQuad.confidence > 0 ? opts.liveQuad : undefined;
      const seeded = seed && width > 0 && height > 0;

      // Every page starts on the one-tap Auto filter when on-device filtering
      // exists; in Expo Go (no Skia) enhancement stays undefined and the
      // original pipeline is untouched.
      // Preferences pick the starting filter (Phase 8): auto-enhance off
      // means 'original', which isNeutralEnhancement short-circuits — no
      // bake, no second upload.
      const prefs = getPreferences();
      const enhancement = skiaAvailable
        ? { ...defaultEnhancement(), filter: prefs.autoEnhance ? prefs.defaultFilter : ('original' as const) }
        : undefined;

      const page: ScanPage = {
        id,
        uri: finalUri,
        width,
        height,
        fileName,
        fileSize,
        uploadStatus: 'pending',
        preCropped: opts.preCropped,
        rotation: seeded ? suggestAutoRotation(seed.quad, width, height) : 0,
        detected: seed?.quad,
        confidence: seed?.confidence,
        detectedSize: seeded ? classifyDocSize(seed.quad, width, height) : 'auto',
        enhancement,
      };

      pushHistory();
      // Replace-in-place: consume the armed target exactly once (ref cleared
      // synchronously so a burst can't double-consume it).
      const replaceId = replaceTargetRef.current;
      if (replaceId) {
        replaceTargetRef.current = null;
        setReplaceTargetId(null);
      }
      const replaceIndex = replaceId ? pagesRef.current.findIndex((p) => p.id === replaceId) : -1;
      if (replaceId && replaceIndex >= 0) {
        const old = pagesRef.current[replaceIndex];
        graveyardRef.current.set(old.id, old); // files deferred to clear()
        setPages((prev) => prev.map((p) => (p.id === replaceId ? page : p)));
      } else {
        setPages((prev) => [...prev, page]);
      }
      void uploadAndDetect(page);

      if (enhancement) {
        // Histogram first (the Auto filter's gains depend on it), then the
        // initial bake — all in the background; review gates job creation on
        // enhancedUploadStatus, not on this promise.
        void (async () => {
          const autoParams = (await computeAutoParams(finalUri)) ?? undefined;
          if (autoParams) updatePage(id, { autoParams });
          bakeAndUpload(id, enhancement, autoParams);
        })();
      }
    },
    [uploadAndDetect, updatePage, bakeAndUpload, pushHistory]
  );

  /**
   * Appends a white A4 page. Skia-only (the UI hides the affordance in Expo
   * Go). Blank pages skip detection (preCropped) and the filter bake
   * (neutral 'original' enhancement) — nothing to detect or grade.
   */
  const addBlankPage = useCallback(async () => {
    if (!skiaAvailable) return;
    const blank = await makeBlankPageJpeg();
    if (!blank) return;
    pushHistory();
    sessionFilesRef.current.add(blank.uri);
    pageCounter += 1;
    const id = `scan-${Date.now()}-${pageCounter}`;
    const page: ScanPage = {
      id,
      uri: blank.uri,
      width: blank.width,
      height: blank.height,
      fileName: `blank_${pageCounter}.jpg`,
      fileSize: blank.size,
      uploadStatus: 'pending',
      preCropped: true,
      rotation: 0,
      detectedSize: 'a4',
      enhancement: { ...defaultEnhancement(), filter: 'original' },
    };
    setPages((prev) => [...prev, page]);
    void uploadAndDetect(page);
  }, [pushHistory, uploadAndDetect]);

  const retryUpload = useCallback(
    (id: string) => {
      const page = pagesRef.current.find((p) => p.id === id);
      if (page && page.uploadStatus === 'failed') void uploadAndDetect(page);
    },
    [uploadAndDetect]
  );

  const removePage = useCallback(
    (id: string) => {
      const page = pagesRef.current.find((p) => p.id === id);
      if (!page) return;
      pushHistory();
      // NO file deletion here: undo must be able to resurrect this page, so
      // it parks in the graveyard and clear() owns the actual byte cleanup.
      graveyardRef.current.set(page.id, page);
      setPages((prev) => prev.filter((p) => p.id !== id));
    },
    [pushHistory]
  );

  const movePage = useCallback((id: string, direction: -1 | 1) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === id);
      const target = idx + direction;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  }, []);

  const clear = useCallback(() => {
    // The single point that deletes session bytes: baked JPEGs across live
    // pages AND the graveyard (deduped — duplicates share files), plus
    // session-generated blank pages. Cache-dir originals are left to the OS.
    const toDelete = new Set<string>(sessionFilesRef.current);
    for (const page of [...pagesRef.current, ...graveyardRef.current.values()]) {
      if (page.enhancedUri) toDelete.add(page.enhancedUri);
    }
    for (const uri of toDelete) {
      void FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
    }
    sessionFilesRef.current.clear();
    graveyardRef.current.clear();
    bakeIntentRef.current.clear();
    pastRef.current = [];
    futureRef.current = [];
    replaceTargetRef.current = null;
    setReplaceTargetId(null);
    syncHistDepth();
    setPages([]);
  }, [syncHistDepth]);

  const canUndo = histDepth.past > 0;
  const canRedo = histDepth.future > 0;

  const value = useMemo(
    () => ({
      pages,
      addCapture,
      removePage,
      movePage,
      reorderPages,
      rotatePage,
      flipPage,
      duplicatePage,
      addBlankPage,
      applyCrop,
      updatePage,
      retryUpload,
      applyEnhancement,
      applyEnhancementToAll,
      undo,
      redo,
      canUndo,
      canRedo,
      replaceTargetId,
      setReplaceTarget,
      clear,
    }),
    [
      pages,
      addCapture,
      removePage,
      movePage,
      reorderPages,
      rotatePage,
      flipPage,
      duplicatePage,
      addBlankPage,
      applyCrop,
      updatePage,
      retryUpload,
      applyEnhancement,
      applyEnhancementToAll,
      undo,
      redo,
      canUndo,
      canRedo,
      replaceTargetId,
      setReplaceTarget,
      clear,
    ]
  );

  return <ScanSessionContext.Provider value={value}>{children}</ScanSessionContext.Provider>;
};

export const useScanSession = (): ScanSessionValue => {
  const ctx = useContext(ScanSessionContext);
  if (!ctx) throw new Error('useScanSession must be used within a ScanSessionProvider');
  return ctx;
};
