import { useCallback, useRef, useState } from 'react';

import {
  completeUpload,
  initUpload,
  putPart,
  readFileBlob,
  refreshPartUrls,
  PutPartError,
} from '@/api/uploadClient';
import { PickedFile } from '@/types';

export type FileUploadStatus = 'idle' | 'uploading' | 'completed' | 'failed';

export interface PerFileProgress {
  file: PickedFile;
  loaded: number;
  total: number;
  percentage: number;
  status: FileUploadStatus;
  uploadId?: string;
  error?: string;
}

interface UseFileUploadReturn {
  status: FileUploadStatus;
  progress: number; // aggregate 0-100
  files: PerFileProgress[];
  /** Uploads all files sequentially; resolves to the server upload IDs in order. */
  uploadAll: (files: PickedFile[]) => Promise<string[]>;
  reset: () => void;
}

/** Uploads a single picked file via the presigned multipart flow. */
const uploadSingle = async (
  file: PickedFile,
  onProgress: (loaded: number) => void,
  signal?: AbortSignal
): Promise<string> => {
  const init = await initUpload(file, signal);
  const blob = await readFileBlob(file.uri);
  const partSize = init.partSize > 0 ? init.partSize : blob.size || file.size;

  // Map part number → presigned URL (re-presign on expiry).
  const urlByPart = new Map<number, string>();
  init.parts.forEach((p) => urlByPart.set(p.partNumber, p.url));

  const completed: { partNumber: number; etag: string }[] = [];
  let loadedBase = 0;

  for (let partNumber = 1; partNumber <= Math.max(1, init.totalParts); partNumber += 1) {
    const start = (partNumber - 1) * partSize;
    const end = Math.min(start + partSize, blob.size);
    const chunk = blob.size > partSize ? blob.slice(start, end) : blob;

    let url = urlByPart.get(partNumber);
    const putOnce = (u: string) =>
      putPart(u, chunk, {
        signal,
        onProgress: (loaded) => onProgress(loadedBase + loaded),
      });

    try {
      if (!url) {
        const refreshed = await refreshPartUrls(init.uploadId, [partNumber], signal);
        url = refreshed.parts.find((p) => p.partNumber === partNumber)?.url;
      }
      if (!url) throw new PutPartError('http', 'Missing presigned URL for part.');
      const etag = await putPart(url, chunk, {
        signal,
        onProgress: (loaded) => onProgress(loadedBase + loaded),
      });
      completed.push({ partNumber, etag });
    } catch (err) {
      if (err instanceof PutPartError && err.kind === 'expired') {
        // Re-presign this part once and retry.
        const refreshed = await refreshPartUrls(init.uploadId, [partNumber], signal);
        const freshUrl = refreshed.parts.find((p) => p.partNumber === partNumber)?.url;
        if (!freshUrl) throw err;
        const etag = await putOnce(freshUrl);
        completed.push({ partNumber, etag });
      } else {
        throw err;
      }
    }

    loadedBase += end - start;
    onProgress(loadedBase);
  }

  await completeUpload(init.uploadId, completed, signal);
  return init.uploadId;
};

export const useFileUpload = (): UseFileUploadReturn => {
  const [status, setStatus] = useState<FileUploadStatus>('idle');
  const [progress, setProgress] = useState(0);
  const [files, setFiles] = useState<PerFileProgress[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStatus('idle');
    setProgress(0);
    setFiles([]);
  }, []);

  const uploadAll = useCallback(async (picked: PickedFile[]): Promise<string[]> => {
    const controller = new AbortController();
    abortRef.current = controller;

    const totalBytes = picked.reduce((sum, f) => sum + (f.size || 0), 0) || 1;
    const per: PerFileProgress[] = picked.map((file) => ({
      file,
      loaded: 0,
      total: file.size || 0,
      percentage: 0,
      status: 'uploading',
    }));
    setFiles(per);
    setStatus('uploading');
    setProgress(0);

    const uploadedBytesBefore: number[] = [];
    let runningBefore = 0;
    picked.forEach((f) => {
      uploadedBytesBefore.push(runningBefore);
      runningBefore += f.size || 0;
    });

    const ids: string[] = [];
    try {
      for (let i = 0; i < picked.length; i += 1) {
        const file = picked[i];
        // eslint-disable-next-line no-await-in-loop -- parts are uploaded
        // SEQUENTIALLY on purpose. Unlike the web app's 4-way parallelism, a
        // phone has limited bandwidth and memory: concurrent part uploads hold
        // several blobs in memory at once and compete for the same radio, which
        // on a weak connection makes every part slower and raises the chance of
        // one timing out.
        const id = await uploadSingle(
          file,
          (loaded) => {
            const clamped = Math.min(loaded, file.size || loaded);
            setFiles((prev) => {
              const next = [...prev];
              next[i] = {
                ...next[i],
                loaded: clamped,
                percentage: file.size ? Math.round((clamped / file.size) * 100) : 0,
              };
              return next;
            });
            const aggregate = uploadedBytesBefore[i] + clamped;
            setProgress(Math.min(100, Math.round((aggregate / totalBytes) * 100)));
          },
          controller.signal
        );
        ids.push(id);
        setFiles((prev) => {
          const next = [...prev];
          next[i] = { ...next[i], status: 'completed', uploadId: id, percentage: 100 };
          return next;
        });
      }
      setProgress(100);
      setStatus('completed');
      return ids;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upload failed.';
      setStatus('failed');
      setFiles((prev) => prev.map((f) => (f.status === 'completed' ? f : { ...f, status: 'failed', error: message })));
      throw err;
    }
  }, []);

  return { status, progress, files, uploadAll, reset };
};
