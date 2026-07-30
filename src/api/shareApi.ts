/**
 * Share-link API client (Phase 6). Backed by job-service: the app uploads
 * bytes through the normal presigned-upload flow, then trades the uploadId
 * for an expiring public URL here. The URL embeds the redeem token and is
 * returned exactly once — the server stores only its hash.
 */

import { apiJson } from './client';

export type ShareExpiry = '1h' | '24h' | '7d';

export interface ShareLink {
  id: string;
  fileName: string;
  fileSize: number;
  expiresAt: string;
  url: string;
}

export const createShareLink = async (
  uploadId: string,
  expiresIn: ShareExpiry
): Promise<ShareLink> => {
  const res = await apiJson<{ data: ShareLink }>('/api/share', {
    method: 'POST',
    body: JSON.stringify({ uploadId, expiresIn }),
  });
  return res.data;
};

/** Owner-only; guest shares simply expire. */
export const revokeShareLink = async (id: string): Promise<void> => {
  await apiJson(`/api/share/${id}`, { method: 'DELETE' });
};
