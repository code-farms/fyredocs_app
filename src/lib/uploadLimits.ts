/**
 * Pick-time upload limits — the ONE place the app decides whether a selection
 * may be added to a job. Mirrors what the backend enforces, so a file is
 * rejected the moment it is picked instead of after a 413/400 mid-upload:
 *
 *   per file  ≤ min(plan.maxFileSizeMb, plan.maxJobInputMb, tool cap if any)  → FILE_TOO_LARGE
 *   files     ≤ min(plan.maxFilesPerJob, tool.maxFiles)                       → TOO_MANY_FILES
 *   job total ≤ plan.maxJobInputMb (existing + new)                            → JOB_TOO_LARGE
 *
 * Plan numbers come from the server (user.planLimits, else GET /auth/plans).
 * The only fallback is GUEST_FALLBACK_LIMITS (numbers in src/config/planLimits.ts),
 * used until /auth/plans loads. MB is binary (1024 * 1024), matching the backend's comparison.
 *
 * PURE — no React, no network — so it is table-tested in isolation.
 */
import type { PlanLimits } from '@/api/authClient';
import type { PickedFile, ToolDefinition } from '@/types';
import { PLAN_LIMIT_FALLBACKS } from '@/config/planLimits';

export const MB = 1024 * 1024;

/** Guest limits used ONLY until /auth/plans answers (values: src/config/planLimits.ts). */
export const GUEST_FALLBACK_LIMITS: PlanLimits = {
  name: 'guest',
  maxFileSizeMb: PLAN_LIMIT_FALLBACKS.guest.maxFileSizeMb,
  maxFilesPerJob: PLAN_LIMIT_FALLBACKS.guest.maxFilesPerJob,
  maxJobInputMb: PLAN_LIMIT_FALLBACKS.guest.maxJobInputMb,
  retentionDays: PLAN_LIMIT_FALLBACKS.guest.retentionDays,
};

export type UploadLimitReason = 'fileSize' | 'fileCount' | 'jobTotal';

export type UploadLimitResult =
  | { ok: true }
  | { ok: false; reason: UploadLimitReason; message: string };

type LimitTool = Pick<ToolDefinition, 'maxFiles' | 'maxFileSize'>;
type SizedFile = Pick<PickedFile, 'name' | 'size'>;

/**
 * The limits that apply to this session: the user's own planLimits, else the
 * matching row of the public plan list, else the list's guest row, else the
 * static guest fallback.
 */
export const resolvePlanLimits = (
  userLimits: PlanLimits | null | undefined,
  plans: readonly PlanLimits[] | null | undefined,
  planName: string,
): PlanLimits => {
  if (userLimits) return userLimits;
  const list = plans ?? [];
  const byName = (n: string) => list.find((p) => p.name.toLowerCase() === n.toLowerCase());
  return byName(planName) ?? byName('guest') ?? GUEST_FALLBACK_LIMITS;
};

/** Largest single file allowed, in bytes. */
export const maxFileBytes = (limits: PlanLimits, tool: LimitTool): number => {
  const caps = [limits.maxFileSizeMb * MB, limits.maxJobInputMb * MB];
  if (tool.maxFileSize && tool.maxFileSize > 0) caps.push(tool.maxFileSize);
  return Math.min(...caps);
};

/** Most files one job may hold. */
export const maxFilesPerJob = (limits: PlanLimits, tool: LimitTool): number =>
  Math.min(limits.maxFilesPerJob, tool.maxFiles);

/** "20 MB", "2.5 MB" — the exact limit, in the backend's binary MB. */
export const formatMb = (bytes: number): string => {
  const mb = bytes / MB;
  return `${Number.isInteger(mb) ? mb : Number(mb.toFixed(1))} MB`;
};

/**
 * May `incoming` be added to `existing`? All-or-nothing: on a violation none of
 * the incoming files should be added. Unknown sizes (0) pass the size checks —
 * the server still enforces them.
 */
export const validateUploadSelection = ({
  limits,
  tool,
  existing,
  incoming,
}: {
  limits: PlanLimits;
  tool: LimitTool;
  existing: readonly SizedFile[];
  incoming: readonly SizedFile[];
}): UploadLimitResult => {
  const countLimit = maxFilesPerJob(limits, tool);
  const total = existing.length + incoming.length;
  if (total > countLimit) {
    const room = Math.max(countLimit - existing.length, 0);
    return {
      ok: false,
      reason: 'fileCount',
      message:
        `You can add up to ${countLimit} file${countLimit === 1 ? '' : 's'} to one job` +
        (existing.length > 0 ? ` — there's room for ${room} more.` : ` — you picked ${incoming.length}.`),
    };
  }

  const fileLimit = maxFileBytes(limits, tool);
  const tooBig = incoming.find((f) => f.size > fileLimit);
  if (tooBig) {
    return {
      ok: false,
      reason: 'fileSize',
      message: `"${tooBig.name}" is larger than the ${formatMb(fileLimit)} limit per file.`,
    };
  }

  const jobLimit = limits.maxJobInputMb * MB;
  const totalBytes = [...existing, ...incoming].reduce((sum, f) => sum + (f.size > 0 ? f.size : 0), 0);
  if (totalBytes > jobLimit) {
    return {
      ok: false,
      reason: 'jobTotal',
      message: `Together these files are larger than the ${formatMb(jobLimit)} limit for one job.`,
    };
  }

  return { ok: true };
};
