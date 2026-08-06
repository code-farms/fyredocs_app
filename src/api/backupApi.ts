/**
 * Backup API client (Phase 9). job-service owns the byte half: the app
 * uploads through the normal presigned flow, then trades the uploadId here
 * for a durable storage key under the caller's backups/ prefix. The key is
 * what document-service accepts as storagePath — it validates the prefix
 * embeds the caller's own user id.
 */

import { apiJson } from './client';

export interface BackupResult {
  storageKey: string;
  fileName: string;
  fileSize: number;
  contentType: string;
}

export const registerBackup = async (uploadId: string, fileName: string): Promise<BackupResult> => {
  const res = await apiJson<{ data: BackupResult }>('/api/backup', {
    method: 'POST',
    body: JSON.stringify({ uploadId, fileName }),
  });
  return res.data;
};
