import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

/**
 * Downloads a result file and hands it to the OS share sheet (save to Files,
 * open in another app, etc.). The download endpoint returns a 302 to a
 * presigned MinIO URL; `downloadAsync` follows the redirect and shares the
 * device cookie jar, so the authenticated `/api/.../download` request works.
 */
export const downloadAndShare = async (url: string, fileName: string): Promise<void> => {
  const safeName = (fileName || 'download').replace(/[^\w.\-]+/g, '_');
  const target = `${FileSystem.cacheDirectory}${Date.now()}_${safeName}`;

  const { uri, status } = await FileSystem.downloadAsync(url, target);
  if (status < 200 || status >= 400) {
    throw new Error(`Download failed with status ${status}.`);
  }

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri);
  }
  return;
};
