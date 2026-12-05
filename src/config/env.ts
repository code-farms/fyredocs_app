import { Platform } from 'react-native';

/**
 * Base URL of the FyreDocs Caddy edge (which fronts the api-gateway + MinIO).
 *
 * Configure per environment with `EXPO_PUBLIC_API_BASE_URL` (e.g. in `.env`
 * or `app.config`). On a physical device this MUST be your machine's LAN IP
 * (e.g. http://192.168.1.20) — `localhost` on a device points to the device.
 *
 * Defaults, when the env var is unset:
 *  - release builds → https://fyredocs.com
 *  - dev, Android emulator → http://10.0.2.2 (host loopback alias)
 *  - dev, iOS simulator / web → http://localhost
 */
const DEV_DEFAULT_BASE_URL = Platform.OS === 'android' ? 'http://10.0.2.2' : 'http://localhost';

/** Release builds must never fall back to a loopback host: use the live edge. */
export const PRODUCTION_BASE_URL = 'https://fyredocs.com';

const DEFAULT_BASE_URL = __DEV__ ? DEV_DEFAULT_BASE_URL : PRODUCTION_BASE_URL;

/**
 * Legal pages live on the public site, not the API host: a dev build pointed
 * at a LAN backend must still open the real policy the stores review.
 */
export const LEGAL_URLS = {
  privacy: `${PRODUCTION_BASE_URL}/privacy`,
  terms: `${PRODUCTION_BASE_URL}/terms`,
} as const;

const envUrl = (process.env.EXPO_PUBLIC_API_BASE_URL ?? '').trim();

export const API_BASE_URL = (envUrl.length > 0 ? envUrl : DEFAULT_BASE_URL).replace(/\/$/, '');

/**
 * API version namespacing.
 *
 * The gateway serves every route under both the legacy unversioned prefixes
 * (`/api/jobs`, `/auth/login`, `/admin/...`) and a canonical versioned root
 * (`/api/v1/...`). Call sites keep the legacy spelling; the rewrite happens
 * here, at the single point where a URL is built. Builds already in the wild
 * keep working because the legacy aliases remain live.
 *
 * Set `EXPO_PUBLIC_API_VERSION_PREFIX=''` to target an older gateway that has
 * no /api/v1 aliases.
 */
const versionPrefixEnv = process.env.EXPO_PUBLIC_API_VERSION_PREFIX;
export const API_VERSION_PREFIX =
  versionPrefixEnv === undefined ? '/api/v1' : versionPrefixEnv.trim();

const versionPath = (path: string): string => {
  const prefix = API_VERSION_PREFIX;
  if (!prefix) return path;

  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (normalized === prefix || normalized.startsWith(`${prefix}/`)) return normalized;
  if (normalized === '/api') return prefix;
  if (normalized.startsWith('/api/')) return `${prefix}${normalized.slice('/api'.length)}`;
  if (normalized === '/auth' || normalized.startsWith('/auth/')) return `${prefix}${normalized}`;
  if (normalized === '/admin' || normalized.startsWith('/admin/')) return `${prefix}${normalized}`;
  return normalized;
};

export const buildApiUrl = (path: string): string => {
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return `${API_BASE_URL}${versionPath(path)}`;
};
