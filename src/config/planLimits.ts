/**
 * Plan limit fallbacks: the ONE place in the app that holds plan numbers.
 *
 * The live limits are the `subscription_plans` rows, read from /auth/plans (and
 * the user's own `planLimits`). They can change in the database at any time
 * without an app release. These values are used only until that data loads,
 * or if it cannot be loaded.
 *
 * Same numbers as the backend's shared/config/plan_limits.go and the web app's
 * src/config/planLimits.ts.
 */
export const PLAN_LIMIT_FALLBACKS = {
  guest: { maxFileSizeMb: 20, maxFilesPerJob: 5, maxJobInputMb: 100, maxOcrPages: 10, retentionDays: 0 },
  free: { maxFileSizeMb: 50, maxFilesPerJob: 10, maxJobInputMb: 300, maxOcrPages: 30, retentionDays: 7 },
  pro: { maxFileSizeMb: 300, maxFilesPerJob: 50, maxJobInputMb: 300, maxOcrPages: 200, retentionDays: 30 },
} as const;

/**
 * Minutes a guest's files are kept before they are deleted: the backend's
 * GUEST_JOB_TTL (default PlanGuestJobTTL in shared/config/plan_limits.go).
 * Same constant as the web app's src/config/planLimits.ts.
 */
export const GUEST_RETENTION_MINUTES = 30;
