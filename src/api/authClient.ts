import { buildApiUrl } from '@/config/env';

/**
 * Auth client. Ported from the web app's src/auth/authClient.ts. Relies on the
 * native cookie jar for the httpOnly session cookies (no Authorization header).
 */

export type AuthUser = {
  id: string;
  email?: string;
  fullName?: string;
  country?: string;
  phone?: string;
  image?: string;
  role?: string;
  planName?: string;
  /** The plan's upload limits, sent with every user payload. Absent on an
   *  older server — callers fall back to the public /auth/plans list. */
  planLimits?: PlanLimits;
  scope?: string[] | string;
  [key: string]: unknown;
};

/** Upload limits of one plan, as the backend enforces them (MB = 1024*1024). */
export type PlanLimits = {
  name: string;
  maxFileSizeMb: number;
  maxFilesPerJob: number;
  maxJobInputMb: number;
  retentionDays: number;
  /** Pages per OCR job (subscription_plans.max_ocr_pages). Optional: older
   *  servers omit it — read it through ocrPageLimit() in lib/uploadLimits. */
  maxOcrPages?: number;
};

/** A row of the public GET /auth/plans list. */
export type Plan = PlanLimits & { id?: string | number; createdAt?: string };

export type AuthCredentials = { email: string; password: string };

export type AuthSignupCredentials = AuthCredentials & {
  fullName: string;
  country: string;
  phone?: string;
  image?: string;
};

export class AuthError extends Error {
  code: string;
  status?: number;
  constructor(code: string, message: string, status?: number) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.status = status;
  }
}

type AuthResponse = Record<string, unknown> | null;

const parseResponseBody = async (response: Response): Promise<AuthResponse> => {
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    return response.json().catch(() => null);
  }
  const text = await response.text().catch(() => '');
  return text ? { message: text } : null;
};

const parseAuthError = async (response: Response): Promise<AuthError> => {
  const body = await parseResponseBody(response);
  const err = (body?.error ?? {}) as { code?: string; details?: string; message?: string };
  const message =
    err.details ??
    err.message ??
    (body?.message as string | undefined) ??
    'Something went wrong. Please try again.';
  return new AuthError(err.code ?? 'SERVER_ERROR', message, response.status);
};

const normalizeUser = (data: AuthResponse): AuthUser | null => {
  if (!data || typeof data !== 'object') return null;
  const nested = data.data as Record<string, unknown> | undefined;
  const raw =
    (nested?.user as Record<string, unknown> | undefined) ??
    (nested?.profile as Record<string, unknown> | undefined) ??
    (data.user as Record<string, unknown> | undefined) ??
    (data.profile as Record<string, unknown> | undefined) ??
    (typeof nested === 'object' && nested !== null ? nested : null) ??
    data;
  if (!raw || typeof raw !== 'object') return null;

  const id = (raw.id ?? raw.userId ?? raw.sub) as string | number | undefined;
  if (!id) return null;

  return {
    ...raw,
    id: String(id),
    email: raw.email as string | undefined,
    fullName: raw.fullName as string | undefined,
    country: raw.country as string | undefined,
    phone: raw.phone as string | undefined,
    image: raw.image as string | undefined,
    role: raw.role as string | undefined,
    planName: raw.planName as string | undefined,
    planLimits: normalizePlanLimits(raw.planLimits),
    scope: raw.scope as string[] | string | undefined,
  };
};

const positiveNumber = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
};

/** Raw plan object → PlanLimits, or undefined when any limit is missing. */
export const normalizePlanLimits = (raw: unknown): PlanLimits | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const maxFileSizeMb = positiveNumber(r.maxFileSizeMb);
  const maxFilesPerJob = positiveNumber(r.maxFilesPerJob);
  const maxJobInputMb = positiveNumber(r.maxJobInputMb);
  if (maxFileSizeMb === null || maxFilesPerJob === null || maxJobInputMb === null) return undefined;
  return {
    name: typeof r.name === 'string' ? r.name : '',
    maxFileSizeMb,
    maxFilesPerJob,
    maxJobInputMb,
    retentionDays: positiveNumber(r.retentionDays) ?? 0,
    ...(positiveNumber(r.maxOcrPages) !== null ? { maxOcrPages: positiveNumber(r.maxOcrPages)! } : {}),
  };
};

const extractAccessExpiresAt = (data: AuthResponse): number | null => {
  if (!data || typeof data !== 'object') return null;
  const nested = data.data as Record<string, unknown> | undefined;
  const ms = (nested?.accessExpiresAt ?? data.accessExpiresAt) as number | undefined;
  return typeof ms === 'number' && ms > 0 ? ms : null;
};

const authRequest = async (path: string, options: RequestInit = {}): Promise<AuthResponse> => {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) headers.set('Content-Type', 'application/json');

  const response = await fetch(buildApiUrl(path), { ...options, headers });
  if (!response.ok) throw await parseAuthError(response);
  return parseResponseBody(response);
};

export const login = async (credentials: AuthCredentials) => {
  const data = await authRequest('/auth/login', { method: 'POST', body: JSON.stringify(credentials) });
  const user = normalizeUser(data);
  if (!user) throw new AuthError('SERVER_ERROR', 'Invalid user data returned from server.');
  return { user, accessExpiresAt: extractAccessExpiresAt(data) };
};

export const signup = async (credentials: AuthSignupCredentials) => {
  const data = await authRequest('/auth/signup', { method: 'POST', body: JSON.stringify(credentials) });
  const user = normalizeUser(data);
  if (!user) throw new AuthError('SERVER_ERROR', 'Invalid user data returned from server.');
  return { user, accessExpiresAt: extractAccessExpiresAt(data) };
};

export const getMe = async () => {
  const data = await authRequest('/auth/me', { method: 'GET' });
  const user = normalizeUser(data);
  if (!user) throw new AuthError('SERVER_ERROR', 'Invalid user response.');
  return user;
};

export const getProfile = async () => {
  const data = await authRequest('/auth/profile', { method: 'GET' });
  const user = normalizeUser(data);
  if (!user) throw new AuthError('SERVER_ERROR', 'Invalid profile response.');
  return user;
};

export const refreshSession = async (): Promise<{
  user: AuthUser;
  accessExpiresAt: number | null;
} | null> => {
  const data = await authRequest('/auth/refresh', { method: 'POST' });
  const user = normalizeUser(data);
  if (!user) return null;
  return { user, accessExpiresAt: extractAccessExpiresAt(data) };
};

export const forgotPassword = (email: string) =>
  authRequest('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });

export const logout = async () => {
  await authRequest('/auth/logout', { method: 'POST' });
};

/**
 * Permanently deletes the signed-in account and its cloud data
 * (DELETE /auth/me). The password is re-checked server-side, so a wrong one
 * throws AuthError INVALID_CREDENTIALS and nothing is deleted.
 */
export const deleteAccount = async (password: string) => {
  await authRequest('/auth/me', { method: 'DELETE', body: JSON.stringify({ password }) });
};

/** Public plan list (GET /auth/plans, no login). Malformed rows are dropped. */
export const getPlans = async (): Promise<Plan[]> => {
  const data = await authRequest('/auth/plans', { method: 'GET' });
  const nested = data?.data as Record<string, unknown> | undefined;
  const rows = (nested?.plans ?? data?.plans) as unknown;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    const limits = normalizePlanLimits(row);
    if (!limits || !limits.name) return [];
    const r = row as Record<string, unknown>;
    return [{ ...limits, id: r.id as string | number | undefined, createdAt: r.createdAt as string | undefined }];
  });
};
