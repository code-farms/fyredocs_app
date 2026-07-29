/**
 * Safe access to react-native-vision-camera (Pro mode's camera stack).
 *
 * VisionCamera v5 is a Nitro module: importing it creates native hybrid
 * objects, which throws in Expo Go's fixed runtime. Same defensive-require
 * pattern as src/lib/scanner/native.ts — in a dev/production build the module
 * resolves and Pro mode gets live on-device edge detection; in Expo Go it
 * stays null and Pro mode renders the plain expo-camera screen instead.
 */

import type * as VisionCameraModule from 'react-native-vision-camera';

export type VisionCamera = typeof VisionCameraModule;

let visionCamera: VisionCamera | null = null;

try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('react-native-vision-camera') as Partial<VisionCamera> | undefined;
  // Probe a couple of exports so a broken partial install fails here, at
  // startup, rather than mid-render inside the camera screen.
  if (mod?.Camera && mod?.useCameraDevice && mod?.useFrameOutput && mod?.usePhotoOutput) {
    visionCamera = mod as VisionCamera;
  }
} catch {
  visionCamera = null;
}

/** True when VisionCamera (live edge preview) is available in this runtime. */
export const visionCameraAvailable = visionCamera !== null;

/** Returns the VisionCamera module, or throws if unavailable. */
export const getVisionCamera = (): VisionCamera => {
  if (!visionCamera) throw new Error('VisionCamera unavailable in this runtime');
  return visionCamera;
};
