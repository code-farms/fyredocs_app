import { useCallback, useEffect, useRef, useState } from 'react';

import { Job, SplitOptions, ToolId, ToolOptions, WatermarkOptions } from '@/types';
import { apiJson, apiRequest } from '@/api/client';
import { buildJobPath } from '@/lib/toolApi';
import { ApiJob, mapApiJob } from '@/lib/jobMapper';
import { setJobWorkspaceHint } from '@/api/documentsApi';
import { getActiveOrgId } from '@/context/ActiveOrgContext';

interface UseJobOptions {
  pollingInterval?: number;
  maxPollingAttempts?: number;
  onComplete?: (job: Job) => void;
  onError?: (error: string) => void;
}

interface UseJobReturn {
  job: Job | null;
  createJob: (toolId: ToolId, fileIds: string[], options: ToolOptions) => void;
  cancelJob: () => void;
  retryJob: () => void;
  resetJob: () => void;
  isPolling: boolean;
}

/** Validates and normalizes per-tool options into the backend payload shape. */
/**
 * Translates UI options into each tool's backend payload.
 *
 * THE OTHER HALF of the contract described in
 * src/components/options/ToolOptionsPanel.tsx — the keys read here must match the
 * keys that component writes, with nothing enforcing it. Also diverges from the web
 * app's own copy in src/hooks/useJob.ts, so a tool's options can behave differently
 * on mobile than on web without any signal.
 */
export const normalizeOptions = (toolId: ToolId, options: ToolOptions) => {
  if (!options) return undefined;

  switch (toolId) {
    case 'split': {
      const opts = options as SplitOptions;
      if (opts.mode === 'range') {
        const range = opts.range?.trim();
        if (!range) throw new Error('Page range is required for split.');
        return { mode: 'range', range };
      }
      if (opts.mode === 'extract') {
        const span = opts.span;
        if (!span || span < 1) throw new Error('Page count per chunk is required for extract.');
        return { mode: 'extract', range: String(span) };
      }
      if (opts.mode === 'equal') {
        const span = opts.span;
        if (!span || span < 2) throw new Error('Number of parts is required for equal split.');
        return { mode: 'equal', range: String(span) };
      }
      return { mode: 'all', range: 'all' };
    }
    case 'reorder': {
      const order = (options as { order?: string }).order?.trim();
      if (!order) throw new Error('Page order is required for reorder.');
      return { order };
    }
    case 'remove-pages':
    case 'extract-pages': {
      const pages = (options as { pages?: string }).pages?.trim();
      if (!pages) throw new Error('Page selection is required.');
      return { pages };
    }
    case 'compress': {
      const quality = (options as { quality?: string }).quality || 'ebook';
      return { quality };
    }
    case 'ocr': {
      const opts = options as { language?: string; dpi?: string };
      return { language: opts.language || 'eng', ...(opts.dpi ? { dpi: opts.dpi } : {}) };
    }
    case 'scan-to-pdf': {
      const opts = options as import('@/types').ScanToPdfOptions;
      const pages = (opts.pages ?? []).map((p) => ({
        ...(p.corners ? { corners: p.corners } : {}),
        ...(p.rotation ? { rotation: p.rotation } : {}),
      }));
      const hasPageWork = pages.some((p) => 'corners' in p || 'rotation' in p);
      const payload: Record<string, unknown> = {
        ...(opts.ocr ? { ocr: true } : {}),
        ...(opts.ocr && opts.language ? { language: opts.language } : {}),
        ...(opts.pageSize && opts.pageSize !== 'auto' ? { pageSize: opts.pageSize } : {}),
        ...(opts.enhance && opts.enhance !== 'none' ? { enhance: opts.enhance } : {}),
        ...(hasPageWork ? { pages } : {}),
      };
      return Object.keys(payload).length > 0 ? payload : undefined;
    }
    case 'password-protect': {
      const password = (options as { password?: string }).password;
      if (!password) throw new Error('Password is required.');
      return { password };
    }
    case 'unlock-pdf': {
      const password = (options as { password?: string }).password;
      if (!password) throw new Error('Password is required.');
      return { password };
    }
    case 'rotate': {
      const opts = options as { rotation?: number; applyToPages?: string };
      if (!opts.rotation) throw new Error('Rotation angle is required.');
      return { rotation: opts.rotation, applyToPages: opts.applyToPages || 'all' };
    }
    case 'add-page-numbers': {
      const opts = options as { position?: string; startNumber?: number; fontSize?: number; format?: string };
      return {
        position: opts.position || 'bottom-center',
        startNumber: opts.startNumber ?? 1,
        fontSize: opts.fontSize ?? 12,
        format: opts.format || '{n}',
      };
    }
    case 'watermark': {
      const opts = options as WatermarkOptions;
      if (opts.type === 'text' && !opts.text?.trim()) throw new Error('Watermark text is required.');
      if (opts.type === 'image' && !opts.imageData) throw new Error('Watermark image is required.');
      return {
        type: opts.type,
        ...(opts.type === 'text' ? { text: opts.text, fontSize: opts.fontSize, color: opts.color } : {}),
        ...(opts.type === 'image' ? { imageData: opts.imageData, scale: opts.scale } : {}),
        position: opts.position,
        opacity: opts.opacity,
      };
    }
    // Tools with no options
    case 'merge':
    case 'repair-pdf':
    case 'pdf-to-word':
    case 'pdf-to-excel':
    case 'pdf-to-image':
    case 'pdf-to-ppt':
    case 'pdf-to-html':
    case 'pdf-to-text':
    case 'pdf-to-pdfa':
    case 'word-to-pdf':
    case 'excel-to-pdf':
    case 'image-to-pdf':
    case 'powerpoint-to-pdf':
    case 'html-to-pdf':
      return undefined;
    default:
      return options as Record<string, unknown>;
  }
};

/**
 * Job lifecycle hook. Ported from the web app, using the polling path only
 * (React Native has no EventSource): create → poll GET .../{jobId} every 2s
 * with monotonic progress until a terminal state, then surface the download.
 */
export const useJob = ({
  pollingInterval = 2000,
  // 300 attempts at the 2s mobile interval is a ~10 minute ceiling, matched to the
  // longest jobs the backend allows (large OCR). Lower and a legitimate slow job
  // would be abandoned mid-flight; higher and a genuinely stuck job polls the radio
  // indefinitely on battery.
  maxPollingAttempts = 300,
  onComplete,
  onError,
}: UseJobOptions = {}): UseJobReturn => {
  const [job, setJob] = useState<Job | null>(null);
  const [isPolling, setIsPolling] = useState(false);
  const pollingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptsRef = useRef(0);
  const maxProgressRef = useRef(0);
  const lastJobRef = useRef<{ toolId: ToolId; fileIds: string[]; options: ToolOptions } | null>(null);

  const stopPolling = useCallback(() => {
    if (pollingTimerRef.current) {
      clearTimeout(pollingTimerRef.current);
      pollingTimerRef.current = null;
    }
    setIsPolling(false);
    attemptsRef.current = 0;
  }, []);

  const startPolling = useCallback(
    (toolId: ToolId, jobId: string, fileIds: string[], options: ToolOptions) => {
      stopPolling();
      setIsPolling(true);

      const poll = async () => {
        try {
          const apiResponse = await apiRequest<{ data: ApiJob }>(buildJobPath(toolId, jobId));
          const mappedJob = mapApiJob(apiResponse.data, toolId, fileIds, options);

          if (mappedJob.state === 'failed') {
            maxProgressRef.current = 0;
          } else if (mappedJob.progress.percentage < maxProgressRef.current) {
            mappedJob.progress.percentage = maxProgressRef.current;
          } else {
            maxProgressRef.current = mappedJob.progress.percentage;
          }

          setJob(mappedJob);

          if (mappedJob.state === 'completed') {
            stopPolling();
            onComplete?.(mappedJob);
            return;
          }
          if (mappedJob.state === 'failed') {
            stopPolling();
            onError?.(mappedJob.error?.message ?? 'The job failed to complete.');
            return;
          }
          attemptsRef.current = 0;
        } catch (error) {
          attemptsRef.current += 1;
          if (attemptsRef.current >= maxPollingAttempts) {
            const message = error instanceof Error ? error.message : 'Failed to poll job status.';
            setJob((prev) =>
              prev
                ? { ...prev, state: 'failed', error: { code: 'POLLING_FAILED', message, isRetryable: true } }
                : prev
            );
            stopPolling();
            onError?.(message);
            return;
          }
        }
        pollingTimerRef.current = setTimeout(poll, pollingInterval);
      };

      void poll();
    },
    [maxPollingAttempts, onComplete, onError, pollingInterval, stopPolling]
  );

  const createJob = useCallback(
    (toolId: ToolId, fileIds: string[], options: ToolOptions) => {
      stopPolling();
      maxProgressRef.current = 0;
      const normalizedIds = fileIds.filter(Boolean);
      if (normalizedIds.length === 0) {
        onError?.('No uploaded files available.');
        return;
      }
      lastJobRef.current = { toolId, fileIds: normalizedIds, options };

      const pendingJob: Job = {
        id: `job-${Date.now()}`,
        toolId,
        state: 'pending',
        progress: { currentStep: 'Submitting job', totalSteps: 3, completedSteps: 0, percentage: 0 },
        createdAt: new Date(),
        updatedAt: new Date(),
        fileIds: normalizedIds,
        options,
      };
      setJob(pendingJob);
      setIsPolling(true);

      void (async () => {
        try {
          const payload: { uploadId?: string; uploadIds?: string[]; options?: Record<string, unknown> } =
            normalizedIds.length > 1 ? { uploadIds: normalizedIds } : { uploadId: normalizedIds[0] };

          const normalizedOptions = normalizeOptions(toolId, options);
          if (normalizedOptions && Object.keys(normalizedOptions).length > 0) {
            payload.options = normalizedOptions;
          }

          const apiResponse = await apiJson<{ data: ApiJob }>(buildJobPath(toolId), {
            method: 'POST',
            body: JSON.stringify(payload),
          });

          const mappedJob = mapApiJob(apiResponse.data, toolId, normalizedIds, options);
          setJob(mappedJob);

          const activeOrg = getActiveOrgId();
          if (activeOrg) void setJobWorkspaceHint(mappedJob.id, activeOrg);

          startPolling(toolId, mappedJob.id, normalizedIds, options);
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Failed to create job.';
          setJob({ ...pendingJob, state: 'failed', error: { code: 'CREATE_FAILED', message, isRetryable: true } });
          setIsPolling(false);
          onError?.(message);
        }
      })();
    },
    [onError, startPolling, stopPolling]
  );

  const cancelJob = useCallback(() => {
    if (!job) return;
    stopPolling();
    void apiRequest(buildJobPath(job.toolId, job.id), { method: 'DELETE' }).catch(() => undefined);
    setJob({ ...job, state: 'failed', error: { code: 'CANCELLED', message: 'Job was cancelled.', isRetryable: true } });
  }, [job, stopPolling]);

  const retryJob = useCallback(() => {
    if (lastJobRef.current) {
      createJob(lastJobRef.current.toolId, lastJobRef.current.fileIds, lastJobRef.current.options);
    }
  }, [createJob]);

  const resetJob = useCallback(() => {
    stopPolling();
    maxProgressRef.current = 0;
    setJob(null);
  }, [stopPolling]);

  useEffect(() => () => stopPolling(), [stopPolling]);

  return { job, createJob, cancelJob, retryJob, resetJob, isPolling };
};
