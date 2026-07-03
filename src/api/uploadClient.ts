import { apiJson, apiRequest } from '@/api/client';
import { PickedFile } from '@/types';

/**
 * Client for S3-presigned multipart uploads. Ported from the web app's
 * uploadClient.ts. Flow: POST /api/upload/init → PUT raw blob(s) to presigned
 * URLs (no cookies) → POST /api/upload/{uploadId}/complete with part ETags.
 *
 * Mobile note: the picked file's `file://` URI is read into a Blob via `fetch`,
 * then sliced per part. The PUT uses XMLHttpRequest (available in RN) to expose
 * upload progress and the ETag response header.
 */

export interface PresignedPart {
  partNumber: number;
  url: string;
}

export interface InitUploadResult {
  uploadId: string;
  key: string;
  partSize: number;
  totalParts: number;
  urlExpiresAt: string;
  parts: PresignedPart[];
}

export interface RefreshPartUrlsResult {
  uploadId: string;
  partSize: number;
  parts: PresignedPart[];
}

export interface CompleteUploadResult {
  uploadId: string;
  fileName: string;
  size: number;
  complete: boolean;
}

export type PutPartErrorKind = 'expired' | 'no-etag' | 'http' | 'network';

export class PutPartError extends Error {
  kind: PutPartErrorKind;
  status?: number;
  constructor(kind: PutPartErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'PutPartError';
    this.kind = kind;
    this.status = status;
  }
}

export const initUpload = async (file: PickedFile, signal?: AbortSignal): Promise<InitUploadResult> => {
  const response = await apiJson<{ data: InitUploadResult }>('/api/upload/init', {
    method: 'POST',
    body: JSON.stringify({
      fileName: file.name,
      fileSize: file.size,
      contentType: file.mimeType || 'application/octet-stream',
    }),
    signal,
  });
  return response.data;
};

export const refreshPartUrls = async (
  uploadId: string,
  partNumbers: number[],
  signal?: AbortSignal
): Promise<RefreshPartUrlsResult> => {
  const query =
    partNumbers.length > 0 ? `?partNumbers=${encodeURIComponent(partNumbers.join(','))}` : '';
  const response = await apiJson<{ data: RefreshPartUrlsResult }>(
    `/api/upload/${uploadId}/parts${query}`,
    { method: 'GET', signal }
  );
  return response.data;
};

export const completeUpload = async (
  uploadId: string,
  parts: { partNumber: number; etag: string }[],
  signal?: AbortSignal
): Promise<CompleteUploadResult> => {
  const response = await apiJson<{ data: CompleteUploadResult }>(
    `/api/upload/${uploadId}/complete`,
    { method: 'POST', body: JSON.stringify({ parts }), signal }
  );
  return response.data;
};

export const abortUpload = (uploadId: string): void => {
  void apiRequest(`/api/upload/${uploadId}`, { method: 'DELETE' }).catch(() => undefined);
};

const stripQuotes = (etag: string) => etag.replace(/^"+|"+$/g, '');
const abortError = () => new DOMException('The upload was aborted.', 'AbortError');

/** Reads a local file:// URI into a Blob so it can be sliced into parts. */
export const readFileBlob = async (uri: string): Promise<Blob> => {
  const res = await fetch(uri);
  return res.blob();
};

/**
 * PUT a raw blob to a presigned URL via XMLHttpRequest. Resolves the de-quoted
 * ETag. Rejection taxonomy matches the web client (expired / no-etag / http /
 * network / abort).
 */
export const putPart = (
  url: string,
  blob: Blob,
  options: { signal?: AbortSignal; onProgress?: (loaded: number) => void } = {}
): Promise<string> =>
  new Promise<string>((resolve, reject) => {
    const { signal, onProgress } = options;
    if (signal?.aborted) {
      reject(abortError());
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.withCredentials = false;

    const onAbort = () => xhr.abort();
    signal?.addEventListener('abort', onAbort);
    const cleanup = () => signal?.removeEventListener('abort', onAbort);

    xhr.upload.onprogress = (event: ProgressEvent) => {
      onProgress?.(event.loaded);
    };

    xhr.onload = () => {
      cleanup();
      if (xhr.status === 403) {
        reject(new PutPartError('expired', 'The upload URL has expired.', 403));
        return;
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new PutPartError('http', `Part upload failed with status ${xhr.status}.`, xhr.status));
        return;
      }
      const etag = xhr.getResponseHeader('ETag');
      if (!etag) {
        reject(
          new PutPartError(
            'no-etag',
            'Upload storage did not return an ETag header — the storage gateway may be misconfigured.'
          )
        );
        return;
      }
      resolve(stripQuotes(etag));
    };

    xhr.onerror = () => {
      cleanup();
      reject(new PutPartError('network', 'Network error while uploading part.'));
    };
    xhr.onabort = () => {
      cleanup();
      reject(abortError());
    };

    xhr.send(blob as unknown as XMLHttpRequestBodyInit);
  });
