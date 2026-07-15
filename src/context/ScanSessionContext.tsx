import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system/legacy';

import { PickedFile } from '@/types';
import { initUpload, putPart, completeUpload, readFileBlob, refreshPartUrls } from '@/api/uploadClient';
import { detectEdges } from '@/lib/scanner/detect';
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
}

interface ScanSessionValue {
  pages: ScanPage[];
  /** Bakes EXIF, registers the page, kicks off upload + detection. */
  addCapture: (uri: string, opts?: { preCropped?: boolean; width?: number; height?: number }) => Promise<void>;
  removePage: (id: string) => void;
  movePage: (id: string, direction: -1 | 1) => void;
  updatePage: (id: string, patch: Partial<ScanPage>) => void;
  retryUpload: (id: string) => void;
  clear: () => void;
}

const ScanSessionContext = createContext<ScanSessionValue | undefined>(undefined);

let pageCounter = 0;

export const ScanSessionProvider = ({ children }: { children: ReactNode }) => {
  const [pages, setPages] = useState<ScanPage[]>([]);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  const updatePage = useCallback((id: string, patch: Partial<ScanPage>) => {
    setPages((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }, []);

  const uploadAndDetect = useCallback(
    async (page: ScanPage) => {
      updatePage(page.id, { uploadStatus: 'uploading' });
      try {
        const file: PickedFile = {
          uri: page.uri,
          name: page.fileName,
          size: page.fileSize,
          mimeType: 'image/jpeg',
        };
        const init = await initUpload(file);
        const blob = await readFileBlob(page.uri);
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
        updatePage(page.id, { uploadStatus: 'uploaded', uploadId: init.uploadId });

        // Pre-cropped pages (native scanner) skip detection — they are
        // already perspective-corrected.
        if (!page.preCropped) {
          const result = await detectEdges(init.uploadId);
          if (result.confidence > 0) {
            const size = classifyDocSize(result.corners, result.width || page.width, result.height || page.height);
            updatePage(page.id, {
              detected: result.corners,
              confidence: result.confidence,
              detectedSize: size,
            });
          }
        }
      } catch {
        updatePage(page.id, { uploadStatus: 'failed' });
      }
    },
    [updatePage]
  );

  const addCapture = useCallback(
    async (uri: string, opts: { preCropped?: boolean; width?: number; height?: number } = {}) => {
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

      const page: ScanPage = {
        id,
        uri: finalUri,
        width,
        height,
        fileName,
        fileSize,
        uploadStatus: 'pending',
        preCropped: opts.preCropped,
        rotation: 0,
        detectedSize: 'auto',
      };
      setPages((prev) => [...prev, page]);
      void uploadAndDetect(page);
    },
    [uploadAndDetect]
  );

  const retryUpload = useCallback(
    (id: string) => {
      const page = pagesRef.current.find((p) => p.id === id);
      if (page && page.uploadStatus === 'failed') void uploadAndDetect(page);
    },
    [uploadAndDetect]
  );

  const removePage = useCallback((id: string) => {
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

  const clear = useCallback(() => setPages([]), []);

  const value = useMemo(
    () => ({ pages, addCapture, removePage, movePage, updatePage, retryUpload, clear }),
    [pages, addCapture, removePage, movePage, updatePage, retryUpload, clear]
  );

  return <ScanSessionContext.Provider value={value}>{children}</ScanSessionContext.Provider>;
};

export const useScanSession = (): ScanSessionValue => {
  const ctx = useContext(ScanSessionContext);
  if (!ctx) throw new Error('useScanSession must be used within a ScanSessionProvider');
  return ctx;
};
