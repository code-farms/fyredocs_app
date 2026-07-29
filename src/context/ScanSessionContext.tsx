import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system/legacy';

import { PickedFile } from '@/types';
import { initUpload, putPart, completeUpload, readFileBlob, refreshPartUrls } from '@/api/uploadClient';
import { suggestAutoRotation } from '@/lib/scanner/autoRotate';
import { detectEdges } from '@/lib/scanner/detect';
import { computeAutoParams, exportFilteredJpeg, skiaAvailable } from '@/lib/scanner/enhanceEngine';
import {
  AutoEnhanceParams,
  PageEnhancement,
  defaultEnhancement,
  isNeutralEnhancement,
} from '@/lib/scanner/filters';
import { DocSize, Quad, classifyDocSize } from '@/lib/scanner/quad';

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
  updatePage: (id: string, patch: Partial<ScanPage>) => void;
  retryUpload: (id: string) => void;
  /** Sets a page's enhancement and re-bakes/re-uploads it in the background. */
  applyEnhancement: (id: string, enhancement: PageEnhancement) => void;
  /** Applies one enhancement to every page (bakes run sequentially). */
  applyEnhancementToAll: (enhancement: PageEnhancement) => void;
  clear: () => void;
}

const ScanSessionContext = createContext<ScanSessionValue | undefined>(undefined);

let pageCounter = 0;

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
        updatePage(id, {
          enhancedUri: undefined,
          enhancedUploadId: undefined,
          enhancedUploadStatus: undefined,
        });
        return;
      }
      updatePage(id, { enhancedUploadStatus: 'pending' });
      bakeQueueRef.current = bakeQueueRef.current.then(async () => {
        const page = pagesRef.current.find((p) => p.id === id);
        if (!page) return; // page was removed while queued
        if (JSON.stringify(page.enhancement) !== JSON.stringify(enhancement)) return; // superseded
        try {
          const baked = await exportFilteredJpeg(id, page.uri, enhancement, autoParams ?? page.autoParams);
          if (!baked) throw new Error('bake failed');
          updatePage(id, { enhancedUri: baked.uri, enhancedUploadStatus: 'uploading' });
          const uploadId = await uploadFile(baked.uri, `enhanced_${page.fileName}`, baked.size);
          const current = pagesRef.current.find((p) => p.id === id);
          if (current && JSON.stringify(current.enhancement) === JSON.stringify(enhancement)) {
            updatePage(id, { enhancedUploadId: uploadId, enhancedUploadStatus: 'uploaded' });
          }
        } catch (e) {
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
      updatePage(id, {
        enhancement,
        enhancedUri: undefined,
        enhancedUploadId: undefined,
        enhancedUploadStatus: undefined,
      });
      bakeAndUpload(id, enhancement);
    },
    [updatePage, bakeAndUpload]
  );

  const applyEnhancementToAll = useCallback(
    (enhancement: PageEnhancement) => {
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
    [bakeAndUpload]
  );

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
        const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.92 });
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
      const enhancement = skiaAvailable ? defaultEnhancement() : undefined;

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
      setPages((prev) => [...prev, page]);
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
    [uploadAndDetect, updatePage, bakeAndUpload]
  );

  const retryUpload = useCallback(
    (id: string) => {
      const page = pagesRef.current.find((p) => p.id === id);
      if (page && page.uploadStatus === 'failed') void uploadAndDetect(page);
    },
    [uploadAndDetect]
  );

  const removePage = useCallback((id: string) => {
    const page = pagesRef.current.find((p) => p.id === id);
    if (page?.enhancedUri) {
      void FileSystem.deleteAsync(page.enhancedUri, { idempotent: true }).catch(() => {});
    }
    setPages((prev) => prev.filter((p) => p.id !== id));
  }, []);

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
    // Baked JPEGs live in the cache dir; the OS would reclaim them
    // eventually, but a finished session has no reason to keep them around.
    for (const page of pagesRef.current) {
      if (page.enhancedUri) {
        void FileSystem.deleteAsync(page.enhancedUri, { idempotent: true }).catch(() => {});
      }
    }
    setPages([]);
  }, []);

  const value = useMemo(
    () => ({
      pages,
      addCapture,
      removePage,
      movePage,
      updatePage,
      retryUpload,
      applyEnhancement,
      applyEnhancementToAll,
      clear,
    }),
    [pages, addCapture, removePage, movePage, updatePage, retryUpload, applyEnhancement, applyEnhancementToAll, clear]
  );

  return <ScanSessionContext.Provider value={value}>{children}</ScanSessionContext.Provider>;
};

export const useScanSession = (): ScanSessionValue => {
  const ctx = useContext(ScanSessionContext);
  if (!ctx) throw new Error('useScanSession must be used within a ScanSessionProvider');
  return ctx;
};
