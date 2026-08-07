/**
 * Feature-detected screen brightness (Phase 11 reading mode). Uses the
 * app-window brightness API (no system permission needed) — the OS restores
 * system brightness when the app backgrounds; the viewer restores it on
 * unmount so the rest of the app is untouched.
 */

type BrightnessModule = {
  getBrightnessAsync: () => Promise<number>;
  setBrightnessAsync: (value: number) => Promise<void>;
  restoreSystemBrightnessAsync?: () => Promise<void>;
};

let brightnessMod: BrightnessModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('expo-brightness') as Partial<BrightnessModule> | undefined;
  if (typeof mod?.setBrightnessAsync === 'function' && typeof mod?.getBrightnessAsync === 'function') {
    brightnessMod = mod as BrightnessModule;
  }
} catch {
  brightnessMod = null;
}

/** True when the brightness native module exists in this runtime. */
export const brightnessControlAvailable = brightnessMod !== null;

export const getBrightness = async (): Promise<number> => {
  try {
    return (await brightnessMod?.getBrightnessAsync()) ?? 1;
  } catch {
    return 1;
  }
};

export const setBrightness = async (value: number): Promise<void> => {
  try {
    await brightnessMod?.setBrightnessAsync(Math.min(1, Math.max(0.05, value)));
  } catch {
    // Best-effort.
  }
};

export const restoreSystemBrightness = async (): Promise<void> => {
  try {
    await brightnessMod?.restoreSystemBrightnessAsync?.();
  } catch {
    // Best-effort.
  }
};
