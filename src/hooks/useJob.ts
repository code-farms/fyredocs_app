import { useCallback, useEffect, useRef, useState } from 'react';

import { Job, ToolId, ToolOptions } from '@/types';
import { ApiHttpError, apiJson, apiRequest } from '@/api/client';
import { buildJobPath } from '@/lib/toolApi';
import { humanizeJobFailure } from '@/lib/jobErrors';
import { normalizeOptions } from '@/lib/jobOptions';
import { ApiJob, mapApiJob } from '@/lib/jobMapper';
import { setJobWorkspaceHint } from '@/api/documentsApi';
import { getActiveOrgId } from '@/context/ActiveOrgContext';
import { useAuth } from '@/auth/authContext';
import { SERVER_EVENTS } from '@/lib/activity/events';
import { trackActivity } from '@/lib/activity/track';

export { normalizeOptions };

/**
 * The server runs one job per user at a time: a create while another of the
 * user's jobs is queued/processing (another tab, the web app, a second device)
 * gets 429 JOB_IN_PROGRESS. Mirrors the web's useBatchJob — wait and retry
 * instead of failing the file.
 */
export const JOB_IN_PROGRESS = 'JOB_IN_PROGRESS';
export const BUSY_RETRY_MS = 3000;
export const BUSY_MAX_RETRIES = 100; // ~5 minutes of waiting for the other job
/** No trailing ellipsis: the processing card appends "…" to every step. */
export const WAITING_ON_SERVER_STEP = 'Waiting for your other file to finish';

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
  const { isAuthenticated } = useAuth();
  // Mirrors so long-lived poll closures see current auth state, and each
  // server job emits exactly one terminal activity event even if a terminal
  // poll response is observed twice.
  const signedInRef = useRef(isAuthenticated);
  useEffect(() => {
    signedInRef.current = isAuthenticated;
  }, [isAuthenticated]);
  const trackedTerminalRef = useRef<string | null>(null);
  // Bumped by every create / cancel / reset, so a create still retrying
  // JOB_IN_PROGRESS stops once the user moved on.
  const createRunRef = useRef(0);

  const trackTerminal = useCallback(
    (
      jobId: string,
      toolId: ToolId,
      status: 'success' | 'failed' | 'cancelled',
      extra?: { failureReason?: string; errorCode?: string }
    ) => {
      if (trackedTerminalRef.current === jobId) return;
      trackedTerminalRef.current = jobId;
      const eventType =
        status === 'success'
          ? SERVER_EVENTS.jobCompleted
          : status === 'cancelled'
            ? SERVER_EVENTS.jobCancelled
            : SERVER_EVENTS.jobFailed;
      trackActivity(
        { eventType, status, toolId, correlationId: jobId, ...extra },
        { signedIn: signedInRef.current }
      );
    },
    []
  );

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
            trackTerminal(jobId, toolId, 'success');
            onComplete?.(mappedJob);
            return;
          }
          if (mappedJob.state === 'failed') {
            stopPolling();
            trackTerminal(jobId, toolId, 'failed', {
              failureReason: mappedJob.error?.message,
              errorCode: mappedJob.error?.code,
            });
            // Phase 19: every consumer gets a human sentence, never the raw
            // worker string — see jobErrors.ts for the code/reason table.
            onError?.(humanizeJobFailure(mappedJob.error?.code, mappedJob.error?.message, toolId));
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
            trackTerminal(jobId, toolId, 'failed', {
              failureReason: message,
              errorCode: 'POLLING_FAILED',
            });
            onError?.(message);
            return;
          }
        }
        pollingTimerRef.current = setTimeout(poll, pollingInterval);
      };

      void poll();
    },
    [maxPollingAttempts, onComplete, onError, pollingInterval, stopPolling, trackTerminal]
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
      const runId = ++createRunRef.current;

      void (async () => {
        try {
          const payload: { uploadId?: string; uploadIds?: string[]; options?: Record<string, unknown> } =
            normalizedIds.length > 1 ? { uploadIds: normalizedIds } : { uploadId: normalizedIds[0] };

          const normalizedOptions = normalizeOptions(toolId, options);
          if (normalizedOptions && Object.keys(normalizedOptions).length > 0) {
            payload.options = normalizedOptions;
          }

          const create = () =>
            apiJson<{ data: ApiJob }>(buildJobPath(toolId), {
              method: 'POST',
              body: JSON.stringify(payload),
            });
          let apiResponse: Awaited<ReturnType<typeof create>> | undefined;
          for (let attempt = 0; !apiResponse; attempt++) {
            try {
              apiResponse = await create();
            } catch (err) {
              const busy = err instanceof ApiHttpError && err.code === JOB_IN_PROGRESS;
              if (!busy || attempt >= BUSY_MAX_RETRIES) throw err;
              if (createRunRef.current !== runId) return;
              setJob((prev) =>
                prev && prev.id === pendingJob.id
                  ? { ...prev, progress: { ...prev.progress, currentStep: WAITING_ON_SERVER_STEP } }
                  : prev
              );
              await new Promise((resolve) => setTimeout(resolve, BUSY_RETRY_MS));
              if (createRunRef.current !== runId) return;
            }
          }
          if (createRunRef.current !== runId) return;

          const mappedJob = mapApiJob(apiResponse.data, toolId, normalizedIds, options);
          trackedTerminalRef.current = null;
          trackActivity(
            {
              eventType: SERVER_EVENTS.jobStarted,
              status: 'started',
              toolId,
              correlationId: mappedJob.id,
              metadata: { fileCount: normalizedIds.length },
            },
            { signedIn: signedInRef.current }
          );
          setJob(mappedJob);

          const activeOrg = getActiveOrgId();
          if (activeOrg) void setJobWorkspaceHint(mappedJob.id, activeOrg);

          startPolling(toolId, mappedJob.id, normalizedIds, options);
        } catch (error) {
          if (createRunRef.current !== runId) return;
          const message = error instanceof Error ? error.message : 'Failed to create job.';
          // The backend's error.code (RATE_LIMIT_EXCEEDED, TOO_MANY_PAGES,
          // JOB_IN_PROGRESS after the wait ran out…) picks the sentence.
          const code = (error instanceof ApiHttpError && error.code) || 'CREATE_FAILED';
          setJob({ ...pendingJob, state: 'failed', error: { code, message, isRetryable: true } });
          setIsPolling(false);
          onError?.(code === 'CREATE_FAILED' ? message : humanizeJobFailure(code, message, toolId));
        }
      })();
    },
    [onError, startPolling, stopPolling]
  );

  const cancelJob = useCallback(() => {
    if (!job) return;
    createRunRef.current++;
    stopPolling();
    trackTerminal(job.id, job.toolId, 'cancelled');
    // POST /cancel stops the server-side worker and keeps the job in history
    // as "cancelled"; a 409 means it had already finished.
    void apiRequest(`${buildJobPath(job.toolId, job.id)}/cancel`, { method: 'POST' }).catch(() => undefined);
    setJob({ ...job, state: 'failed', error: { code: 'CANCELLED', message: 'Job was cancelled.', isRetryable: true } });
  }, [job, stopPolling, trackTerminal]);

  const retryJob = useCallback(() => {
    if (lastJobRef.current) {
      createJob(lastJobRef.current.toolId, lastJobRef.current.fileIds, lastJobRef.current.options);
    }
  }, [createJob]);

  const resetJob = useCallback(() => {
    createRunRef.current++;
    stopPolling();
    maxProgressRef.current = 0;
    setJob(null);
  }, [stopPolling]);

  useEffect(() => () => stopPolling(), [stopPolling]);

  return { job, createJob, cancelJob, retryJob, resetJob, isPolling };
};
