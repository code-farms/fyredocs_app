/**
 * PIN / passcode storage for the app lock (Phase 8). The secret lives in
 * SecureStore — iOS Keychain / Android Keystore-encrypted storage. It is NOT
 * hashed in JS on purpose: the runtime has no crypto primitives (no
 * expo-crypto until the next rebuild, no WebCrypto), and a home-rolled hash
 * would add ceremony without adding protection the OS keystore doesn't
 * already provide. This is the first SecureStore use in the app — tokens
 * deliberately stay out of it (see src/auth/authContext.tsx).
 *
 * Brute-force posture: attempt counting with a doubling, time-boxed lockout
 * (never permanent — the lock must not brick the app).
 */

import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { nextLockoutMs } from '@/lib/lockout';

export { nextLockoutMs };

const SECRET_KEY = 'fyredocs.applock.secret';
const KIND_KEY = 'fyredocs.applock.kind';
// Attempt state is not secret; AsyncStorage keeps SecureStore writes rare.
const ATTEMPTS_KEY = 'fyredocs.applock.attempts';
const LOCKOUT_KEY = 'fyredocs.applock.lockoutUntil';

export type AppSecretKind = 'pin' | 'password';

export interface LockState {
  kind: AppSecretKind | null;
  failures: number;
  /** Epoch ms until which attempts are refused; 0 = not locked out. */
  lockedUntil: number;
}

export const getSecretKind = async (): Promise<AppSecretKind | null> => {
  try {
    const kind = await SecureStore.getItemAsync(KIND_KEY);
    return kind === 'pin' || kind === 'password' ? kind : null;
  } catch {
    return null;
  }
};

export const setAppSecret = async (kind: AppSecretKind, value: string): Promise<void> => {
  await SecureStore.setItemAsync(SECRET_KEY, value);
  await SecureStore.setItemAsync(KIND_KEY, kind);
  await AsyncStorage.multiRemove([ATTEMPTS_KEY, LOCKOUT_KEY]).catch(() => {});
};

export const clearAppSecret = async (): Promise<void> => {
  await SecureStore.deleteItemAsync(SECRET_KEY).catch(() => {});
  await SecureStore.deleteItemAsync(KIND_KEY).catch(() => {});
  await AsyncStorage.multiRemove([ATTEMPTS_KEY, LOCKOUT_KEY]).catch(() => {});
};

export const getLockState = async (): Promise<LockState> => {
  const kind = await getSecretKind();
  let failures = 0;
  let lockedUntil = 0;
  try {
    const [a, l] = await AsyncStorage.multiGet([ATTEMPTS_KEY, LOCKOUT_KEY]);
    failures = Number(a[1]) || 0;
    lockedUntil = Number(l[1]) || 0;
  } catch {
    // Missing state reads as clean.
  }
  return { kind, failures, lockedUntil };
};

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: 'wrong'; lockedUntil: number }
  | { ok: false; reason: 'lockout'; lockedUntil: number }
  | { ok: false; reason: 'unset' };

/** Checks a candidate against the stored secret, driving the lockout state.
 *  Successful verify resets the counter. */
export const verifyAppSecret = async (value: string): Promise<VerifyResult> => {
  const state = await getLockState();
  if (!state.kind) return { ok: false, reason: 'unset' };
  if (state.lockedUntil > Date.now()) {
    return { ok: false, reason: 'lockout', lockedUntil: state.lockedUntil };
  }
  let stored: string | null = null;
  try {
    stored = await SecureStore.getItemAsync(SECRET_KEY);
  } catch {
    stored = null;
  }
  if (stored !== null && stored === value) {
    await AsyncStorage.multiRemove([ATTEMPTS_KEY, LOCKOUT_KEY]).catch(() => {});
    return { ok: true };
  }
  const failures = state.failures + 1;
  const lockoutMs = nextLockoutMs(failures);
  const lockedUntil = lockoutMs > 0 ? Date.now() + lockoutMs : 0;
  await AsyncStorage.multiSet([
    [ATTEMPTS_KEY, String(failures)],
    [LOCKOUT_KEY, String(lockedUntil)],
  ]).catch(() => {});
  return { ok: false, reason: 'wrong', lockedUntil };
};
