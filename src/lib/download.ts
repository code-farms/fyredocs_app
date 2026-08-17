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

/** Shares a file that already exists on device (library bytes) — no download. */
export const shareLocalFile = async (uri: string): Promise<void> => {
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri);
    void recordActivity({ eventType: 'share.os_shared' });
  }
};
