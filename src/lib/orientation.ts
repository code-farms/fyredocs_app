/**
 * Feature-detected screen-orientation control (Phase 11). app.json now sets
 * orientation "default" (landscape allowed) — a BUILD-TIME property, so the
 * current dev client stays portrait until rebuilt. Post-rebuild, the scanner
 * and crop editor lock themselves portrait through this module: their
 * live-quad overlay and framing guides assume the portrait 4:3 camera grid.
 */

import { useEffect } from 'react';

type OrientationModule = {
  lockAsync: (lock: number) => Promise<void>;
  unlockAsync: () => Promise<void>;
  OrientationLock: { PORTRAIT_UP: number };
};

let orientationMod: OrientationModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('expo-screen-orientation') as Partial<OrientationModule> | undefined;
  if (typeof mod?.lockAsync === 'function' && mod?.OrientationLock) {
    orientationMod = mod as OrientationModule;
  }
} catch {
  orientationMod = null;
}

/** True when the orientation native module exists in this runtime. */
export const orientationControlAvailable = orientationMod !== null;

export const lockPortrait = async (): Promise<void> => {
  try {
    await orientationMod?.lockAsync(orientationMod.OrientationLock.PORTRAIT_UP);
  } catch {
    // Best-effort — pre-rebuild builds are portrait-locked globally anyway.
  }
};

export const unlockOrientation = async (): Promise<void> => {
  try {
    await orientationMod?.unlockAsync();
  } catch {
    // Best-effort.
  }
};

/** Locks portrait for the mounted screen's lifetime (scanner/crop). */
export const usePortraitLock = (): void => {
  useEffect(() => {
    void lockPortrait();
    return () => {
      void unlockOrientation();
    };
  }, []);
};
