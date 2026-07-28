import { buildApiUrl } from '@/config/env';

/**
 * Central HTTP client. Ported from the web app's src/lib/apiClient.ts.
 *
 * Auth model: cookie-jar. React Native's native networking (NSURLSession /
 * OkHttp) persists the httpOnly `access_token` / `refresh_token` cookies set by
 * auth-service and resends them automatically on same-host requests — so there
 * is no Authorization header here, exactly like the web app. On a 401 we hit
 * `/auth/refresh` once (shared lock) and retry; if that fails we notify
 * subscribers (the AuthProvider) to force sign-out.
 *
 * THERE IS NO OFFLINE SUPPORT. No NetInfo, no request queue, no react-query
 * persistence — a request made without connectivity simply fails. AsyncStorage
 * holds only four preference flags (scanner mode, app-lock enabled, theme, active
 * org), never response data.
 *
 * What exists instead is graceful degradation in the read paths: several API
 * modules return an empty result rather than throwing (see
 * src/api/documentsApi.ts and src/api/notificationsApi.ts), so a list screen shows
 * an empty state instead of an error. That is a deliberate UX choice and a
 * trade-off worth knowing — it means a caller cannot distinguish "you have no
 * documents" from "the request failed", and neither can the user.
 */

export { buildApiUrl };

type ApiRequestOptions = RequestInit & { skipRefresh?: boolean };

export class ApiHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
  }
}

// ---- unauthorized event bus (RN replacement for window CustomEvent) ----
type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export const onUnauthorized = (listener: UnauthorizedListener): (() => void) => {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
};

const emitUnauthorized = () => {
  unauthorizedListeners.forEach((l) => {
    try {
      l();
    } catch {
      // ignore listener errors
    }
  });
};

const mergeHeaders = (source?: HeadersInit, overrides?: HeadersInit) => {
  const headers = new Headers(source);
  if (overrides) {
    new Headers(overrides).forEach((value, key) => headers.set(key, value));
  }
  return headers;
};

const parseErrorMessage = async (response: Response): Promise<string> => {
  const contentType = response.headers.get('content-type') ?? '';
  let message = response.statusText || `Request failed with ${response.status}`;

  if (contentType.includes('application/json')) {
    const data = await response.json().catch(() => null);
    if (data?.error?.details) message = data.error.details;
    else if (data?.error?.message) message = data.error.message;
    else if (data?.error && typeof data.error === 'string') message = data.error;
    else if (data?.message) message = data.message;
  } else {
    const text = await response.text().catch(() => '');
    if (text) message = text;
  }
  return message;
};

// Shared refresh lock — dedupes concurrent refresh calls.
let refreshPromise: Promise<boolean> | null = null;

const attemptRefresh = async (): Promise<boolean> => {
  try {
    const res = await fetch(buildApiUrl('/auth/refresh'), { method: 'POST' });
    return res.ok;
  } catch {
    return false;
  }
};

export const apiRequest = async <T>(path: string, options: ApiRequestOptions = {}): Promise<T> => {
  const { skipRefresh, ...fetchOptions } = options;
  const headers = new Headers(fetchOptions.headers);

  const response = await fetch(buildApiUrl(path), { ...fetchOptions, headers });

  if (response.status === 401 && !skipRefresh) {
    if (!refreshPromise) {
      refreshPromise = attemptRefresh().finally(() => {
        refreshPromise = null;
      });
    }
    const refreshed = await refreshPromise;
    if (refreshed) {
      return apiRequest<T>(path, { ...options, skipRefresh: true });
    }
    emitUnauthorized();
    throw new ApiHttpError(await parseErrorMessage(response), response.status);
  }

  if (response.status === 403 && !skipRefresh) {
    emitUnauthorized();
    throw new ApiHttpError(await parseErrorMessage(response), response.status);
  }

  if (!response.ok) {
    throw new ApiHttpError(await parseErrorMessage(response), response.status);
  }

  if (response.status === 204) return undefined as T;

  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    return (await response.json()) as T;
  }
  return (await response.text()) as unknown as T;
};

export const apiJson = async <T>(path: string, options: ApiRequestOptions = {}): Promise<T> => {
  const headers = mergeHeaders(options.headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return apiRequest<T>(path, { ...options, headers });
};
