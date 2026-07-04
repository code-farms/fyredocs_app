/**
 * Safe access to the native document scanner (VisionKit / ML Kit).
 *
 * `react-native-document-scanner-plugin` registers its TurboModule with
 * `getEnforcing`, which throws at import time when the native module isn't
 * present — e.g. inside Expo Go, which ships a fixed native runtime without
 * third-party modules. We therefore `require` it defensively: in a dev build
 * (or production build) it resolves; in Expo Go it stays null and the app
 * falls back to Pro (custom-camera) mode instead of crashing.
 */

export type NativeScanStatus = 'success' | 'cancel' | string;

interface NativeScannerModule {
  scanDocument: (opts: { croppedImageQuality?: number; maxNumDocuments?: number }) => Promise<{
    scannedImages?: string[];
    status?: NativeScanStatus;
  }>;
}

let scanner: NativeScannerModule | null = null;
let statusSuccess: NativeScanStatus = 'success';

try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('react-native-document-scanner-plugin');
  if (mod?.default?.scanDocument) {
    scanner = mod.default as NativeScannerModule;
    statusSuccess = mod.ScanDocumentResponseStatus?.Success ?? 'success';
  }
} catch {
  scanner = null;
}

/** True when the native scanner (Auto mode) is available in this runtime. */
export const nativeScannerAvailable = scanner !== null;

export const SCAN_STATUS_SUCCESS = statusSuccess;

/** Runs the native scanner, or throws if unavailable. */
export const scanDocumentNative = (opts: { croppedImageQuality?: number } = {}) => {
  if (!scanner) throw new Error('Native scanner unavailable');
  return scanner.scanDocument(opts);
};
