import { apiRequest } from '@/api/client';

/**
 * Admin analytics fetchers (super-admin only). A focused subset of the web
 * app's adminApi — the metrics the mobile dashboard renders.
 */

type ApiResponse<T> = { success: boolean; message: string; data: T };

const unwrap = async <T>(promise: Promise<ApiResponse<T>>): Promise<T> => (await promise).data;

/** Resolves to null on failure so the UI can render an "awaiting data" slot. */
const optional = async <T>(promise: Promise<ApiResponse<T>>): Promise<T | null> => {
  try {
    return (await promise).data;
  } catch {
    return null;
  }
};

export type OverviewData = {
  date: string;
  signups: number;
  logins: number;
  dau: number;
  guestSessions: number;
  jobsCreated: number;
  jobsCompleted: number;
  jobsFailed: number;
  planLimitHits: number;
};

export type UserGrowthRow = { date: string; signups: number; dau: number };
export type ToolUsageRow = { toolType: string; count: number; completed: number; failed: number };
export type PlanRow = { planName: string; users: number; jobs: number; limitHits: number };

export const fetchOverview = () => optional(apiRequest<ApiResponse<OverviewData>>('/admin/metrics/overview'));

export const fetchUserGrowth = (days = 30) =>
  optional(
    apiRequest<ApiResponse<{ days: number; rows: UserGrowthRow[] }>>(`/admin/metrics/users?days=${days}`)
  ).then((d) => d?.rows ?? []);

export const fetchToolUsage = (days = 30) =>
  optional(
    apiRequest<ApiResponse<{ days: number; rows: ToolUsageRow[] }>>(`/admin/metrics/tools?days=${days}`)
  ).then((d) => d?.rows ?? []);

export const fetchPlanDistribution = (days = 30) =>
  optional(
    apiRequest<ApiResponse<{ days: number; rows: PlanRow[] }>>(`/admin/metrics/plans?days=${days}`)
  ).then((d) => d?.rows ?? []);

export { unwrap };
