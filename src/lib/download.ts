import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

import { recordActivity } from '@/lib/library/store';

/**
 * Downloads a result file into the cache and returns its URI. The download
 * endpoint returns a 302 to a presigned MinIO URL; `downloadAsync` follows
 * the redirect and shares the device cookie jar, so the authenticated
 * `/api/.../download` request works.
 */
export const downloadToCache = async (url: string, fileName: string): Promise<string> => {
  const safeName = (fileName || 'download').replace(/[^\w.\-]+/g, '_');
  const target = `${FileSystem.cacheDirectory}${Date.now()}_${safeName}`;

  const { uri, status } = await FileSystem.downloadAsync(url, target);
  if (status < 200 || status >= 400) {
    throw new Error(`Download failed with status ${status}.`);
  }
  return uri;
};

/** Downloads a result file and hands it to the OS share sheet. */
export const downloadAndShare = async (url: string, fileName: string): Promise<void> => {
  const uri = await downloadToCache(url, fileName);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri);
    void recordActivity({ eventType: 'share.os_shared' });
  }
};

type MediaLibraryModule = typeof import('expo-media-library');

/**
 * Required defensively (same pattern as enhanceEngine.ts): an older dev
 * build or Expo Go without the native module must not crash at import.
 */
const loadMediaLibrary = (): MediaLibraryModule | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-media-library') as Partial<MediaLibraryModule> | undefined;
    return mod?.Asset?.create && mod.requestPermissionsAsync ? (mod as MediaLibraryModule) : null;
  } catch {
    return null;
  }
};

/** Thrown with a user-facing sentence when an image can't be saved to the gallery. */
export class GallerySaveError extends Error {}

/**
 * Saves a local image (file:// with an extension, e.g. .jpg) to the phone's
 * gallery / Photos. Asks only for write access (and only the 'photo'
 * granular permission on Android 13+).
 */
export const saveImageToGallery = async (uri: string): Promise<void> => {
  const media = loadMediaLibrary();
  if (!media) throw new GallerySaveError('Update the app to save images to your gallery.');
  const { granted } = await media.requestPermissionsAsync(true, ['photo']);
  if (!granted) throw new GallerySaveError('Allow photo access in Settings to save to your gallery.');
  await media.Asset.create(uri);
};

/** Shares a file that already exists on device (library bytes) — no download. */
export const shareLocalFile = async (uri: string): Promise<void> => {
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri);
    void recordActivity({ eventType: 'share.os_shared' });
  }
};
