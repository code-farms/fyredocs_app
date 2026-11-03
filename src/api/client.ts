import { buildApiUrl } from '@/config/env';
import { createSseParser } from '@/lib/sse';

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
  /** The envelope's `error.code` when the backend sent one — the key
   *  `humanizeJobFailure` resolves (AI_QUOTA_EXCEEDED, AUTH_UNAUTHORIZED…).
   *  Before Phase 23 it was dropped here, so codes never reached the table. */
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
    this.code = code;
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

/** Envelope body → message + code. Pure — exported for tests. */
export const errorFromEnvelope = (
  data: unknown,
  fallback: string,
): { message: string; code?: string } => {
  const d = data as { error?: unknown; message?: unknown } | null;
  const err = d?.error as { details?: unknown; message?: unknown; code?: unknown } | string | undefined;
  let message = fallback;
  if (err && typeof err === 'object' && typeof err.details === 'string' && err.details) message = err.details;
  else if (err && typeof err === 'object' && typeof err.message === 'string' && err.message) message = err.message;
  else if (typeof err === 'string' && err) message = err;
  else if (typeof d?.message === 'string' && d.message) message = d.message;
  const code = err && typeof err === 'object' && typeof err.code === 'string' && err.code ? err.code : undefined;
  return { message, code };
};

const parseError = async (response: Response): Promise<{ message: string; code?: string }> => {
  const contentType = response.headers.get('content-type') ?? '';
  const fallback = response.statusText || `Request failed with ${response.status}`;

  if (contentType.includes('application/json')) {
    const data = await response.json().catch(() => null);
    return errorFromEnvelope(data, fallback);
  }
  const text = await response.text().catch(() => '');
  return { message: text || fallback };
};

const httpError = async (response: Response): Promise<ApiHttpError> => {
  const { message, code } = await parseError(response);
  return new ApiHttpError(message, response.status, code);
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

/** Dedupes concurrent refreshes — shared by apiRequest and apiStream. */
const refreshOnce = (): Promise<boolean> => {
  if (!refreshPromise) {
    refreshPromise = attemptRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
};

export const apiRequest = async <T>(path: string, options: ApiRequestOptions = {}): Promise<T> => {
  const { skipRefresh, ...fetchOptions } = options;
  const headers = new Headers(fetchOptions.headers);

  const response = await fetch(buildApiUrl(path), { ...fetchOptions, headers });

  if (response.status === 401 && !skipRefresh) {
    const refreshed = await refreshOnce();
    if (refreshed) {
      return apiRequest<T>(path, { ...options, skipRefresh: true });
    }
    emitUnauthorized();
    throw await httpError(response);
  }

  if (response.status === 403 && !skipRefresh) {
    emitUnauthorized();
    throw await httpError(response);
  }

  if (!response.ok) {
    throw await httpError(response);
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

/**
 * POST a JSON body and consume a Server-Sent Events response (Phase 23's AI
 * ops). React Native's global fetch buffers the whole body, so this uses
 * `expo/fetch`, whose `body` is a real ReadableStream and which sends the
 * native cookie jar (`credentials: 'include'` is its default). Required
 * lazily so jest and non-streaming callers never load the native module.
 *
 * Each `data:` frame is JSON-parsed and handed to `onEvent`. A non-SSE 2xx
 * (a proxy that buffered, or the server's JSON fallback) is delivered as one
 * event. Auth semantics match apiRequest: one shared refresh on 401, then
 * sign-out.
 */
export const apiStream = async (
  path: string,
  body: unknown,
  onEvent: (event: unknown) => void,
  signal?: AbortSignal,
  skipRefresh = false,
): Promise<void> => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { fetch: streamFetch } = require('expo/fetch') as { fetch: typeof fetch };
  const response = await streamFetch(buildApiUrl(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(body),
    signal,
  });

  if (response.status === 401 && !skipRefresh) {
    if (await refreshOnce()) return apiStream(path, body, onEvent, signal, true);
    emitUnauthorized();
    throw await httpError(response);
  }
  if (!response.ok) throw await httpError(response);

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('text/event-stream') || !response.body) {
    onEvent(await response.json());
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = createSseParser((data) => {
    try {
      onEvent(JSON.parse(data));
    } catch {
      // a malformed frame is dropped, never fatal to the stream
    }
  });
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.push(decoder.decode(value, { stream: true }));
  }
  parser.push(decoder.decode());
  parser.end();
};
