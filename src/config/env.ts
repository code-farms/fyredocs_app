import { Platform } from 'react-native';

/**
 * Base URL of the FyreDocs Caddy edge (which fronts the api-gateway + MinIO).
 *
 * Configure per environment with `EXPO_PUBLIC_API_BASE_URL` (e.g. in `.env`
 * or `app.config`). On a physical device this MUST be your machine's LAN IP
 * (e.g. http://192.168.1.20) — `localhost` on a device points to the device.
 *
 * Defaults, when the env var is unset:
 *  - Android emulator → http://10.0.2.2 (host loopback alias)
 *  - iOS simulator / web → http://localhost
 */
const DEFAULT_BASE_URL = Platform.OS === 'android' ? 'http://10.0.2.2' : 'http://localhost';

const envUrl = (process.env.EXPO_PUBLIC_API_BASE_URL ?? '').trim();

export const API_BASE_URL = (envUrl.length > 0 ? envUrl : DEFAULT_BASE_URL).replace(/\/$/, '');

export const buildApiUrl = (path: string): string => {
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
};
