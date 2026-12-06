import { Job, JobState, ToolId, ToolOptions } from '@/types';
import { buildApiUrl } from '@/api/client';
import { buildDownloadPath } from '@/lib/toolApi';

/**
 * Maps the backend's job payloads (dual-cased fields) to the app Job shape.
 * Ported verbatim from the web frontend (src/lib/jobMapper.ts).
 */

export interface ApiJob {
  id?: string;
  ID?: string;
  status?: string;
  Status?: string;
  progress?: number | string;
  Progress?: number | string;
  fileName?: string;
  FileName?: string;
  outputFileName?: string;
  OutputFileName?: string;
  fileSize?: number | string;
  FileSize?: number | string;
  failureReason?: string;
  FailureReason?: string;
  errorCode?: string;
  ErrorCode?: string;
  toolType?: string;
  ToolType?: string;
  createdAt?: string;
  CreatedAt?: string;
  updatedAt?: string;
  UpdatedAt?: string;
  completedAt?: string | null;
  CompletedAt?: string | null;
  expiresAt?: string | null;
  ExpiresAt?: string | null;
  metadata?: Record<string, unknown> | null;
  Metadata?: Record<string, unknown> | null;
}

export const parseDate = (value: unknown, fallback: Date) => {
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.valueOf())) return parsed;
  }
  if (value instanceof Date) return value;
  return fallback;
};

export const parseFileSize = (value: unknown) => {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return 0;

  const match = value.trim().toUpperCase().match(/([\d.]+)\s*(B|KB|MB|GB)/);
  if (!match) {
    const parsed = Number(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  const amount = Number(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = {
    B: 1,
    KB: 1024,
    MB: 1024 * 1024,
    GB: 1024 * 1024 * 1024,
  };
  return Math.round(amount * (multipliers[unit] ?? 1));
};

export const mapStatus = (status?: string): JobState => {
  switch (status?.toLowerCase()) {
    case 'queued':
      return 'queued';
    case 'processing':
      return 'processing';
    case 'completed':
      return 'completed';
    case 'failed':
      return 'failed';
    // A user cancel (backend doc 20 §3.2 M2.2) is terminal; shown as a failed
    // job with error code CANCELLED.
    case 'cancelled':
      return 'failed';
    default:
      return 'pending';
  }
};

export const displayJobStatus = (state: JobState): 'processing' | 'completed' | 'failed' => {
  switch (state) {
    case 'completed':
      return 'completed';
    case 'failed':
      return 'failed';
    default:
      return 'processing';
  }
};

export const parseProgress = (value: unknown, state: JobState) => {
  if (typeof value === 'number') return Math.min(100, Math.max(0, value));
  if (typeof value === 'string') {
    const parsed = Number(value.replace('%', '').trim());
    if (!Number.isNaN(parsed)) return Math.min(100, Math.max(0, parsed));
  }
  return state === 'completed' ? 100 : 0;
};

export const mapApiJob = (
  apiJob: ApiJob,
  toolId: ToolId,
  fileIds: string[],
  options: ToolOptions
): Job => {
  const fallbackTime = new Date();
  const id = apiJob.id ?? apiJob.ID ?? `job-${Date.now()}`;
  const status = apiJob.status ?? apiJob.Status ?? 'queued';
  const state = mapStatus(status);
  const progressValue = parseProgress(apiJob.progress ?? apiJob.Progress, state);
  const totalSteps = 3;
  const completedSteps =
    state === 'completed'
      ? totalSteps
      : progressValue > 0
        ? Math.max(1, Math.floor((progressValue / 100) * totalSteps))
        : 0;
  const currentStep =
    state === 'completed' ? 'Completed' : state === 'failed' ? 'Failed' : 'Processing';

  const fileName =
    apiJob.outputFileName ??
    apiJob.OutputFileName ??
    apiJob.fileName ??
    apiJob.FileName ??
    'output.pdf';
  const fileSize = parseFileSize(apiJob.fileSize ?? apiJob.FileSize);
  const downloadUrl = buildApiUrl(buildDownloadPath(toolId, id));

  const createdAt = parseDate(apiJob.createdAt ?? apiJob.CreatedAt, fallbackTime);
  const updatedAt = parseDate(apiJob.updatedAt ?? apiJob.UpdatedAt, fallbackTime);

  // OCR jobs return the extracted text as a metadata sidecar (single-job GET
  // only — list responses arrive scrubbed). Pages are \f-separated.
  const metadata = apiJob.metadata ?? apiJob.Metadata ?? undefined;
  const extractedText =
    typeof metadata?.extractedText === 'string' && metadata.extractedText.length > 0
      ? metadata.extractedText
      : undefined;
  const textTruncated = metadata?.textTruncated === true ? true : undefined;
  // Scan clean-up warnings (e.g. glare that blew out text): kept only when
  // well-formed — a malformed entry is dropped, never rendered.
  const warnings = Array.isArray(metadata?.warnings)
    ? (metadata.warnings as unknown[]).flatMap((w) => {
        const o = w as { page?: unknown; code?: unknown };
        return typeof o?.page === 'number' && typeof o?.code === 'string' ? [{ page: o.page, code: o.code }] : [];
      })
    : [];
  const completedAt =
    state === 'completed' ? parseDate(apiJob.completedAt ?? apiJob.CompletedAt, updatedAt) : undefined;
  const expiresAt = parseDate(apiJob.expiresAt ?? apiJob.ExpiresAt, updatedAt);

  return {
    id,
    toolId,
    state,
    progress: {
      currentStep,
      totalSteps,
      completedSteps,
      percentage: state === 'completed' ? 100 : progressValue,
    },
    createdAt,
    updatedAt,
    completedAt,
    result:
      state === 'completed'
        ? {
            downloadUrl,
            fileName,
            fileSize,
            expiresAt,
            ...(extractedText ? { extractedText } : {}),
            ...(textTruncated ? { textTruncated } : {}),
            ...(warnings.length > 0 ? { warnings } : {}),
          }
        : undefined,
    error:
      state === 'failed'
        ? {
            // errorCode is forward-compat: the backend's pending error-code
            // migration may add it to the job payload; 'FAILED' is today's
            // truth (jobErrors.humanizeJobFailure falls back to the reason).
            code:
              String(status).toLowerCase() === 'cancelled'
                ? 'CANCELLED'
                : apiJob.errorCode ?? apiJob.ErrorCode ?? 'FAILED',
            message: apiJob.failureReason ?? apiJob.FailureReason ?? 'The job failed to complete.',
            isRetryable: true,
          }
        : undefined,
    fileIds,
    options,
  };
};
