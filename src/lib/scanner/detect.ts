import { apiJson } from '@/api/client';
import { Quad, clampQuad, fullImageQuad } from '@/lib/scanner/quad';

/**
 * Edge-detection suggestion for an uploaded capture. The photo must already
 * be uploaded via the presigned flow — detection peeks at the upload without
 * consuming it, so the same uploadId remains valid for job creation.
 */

export interface DetectEdgesResult {
  corners: Quad;
  confidence: number;
  /** Decoded pixel grid the corners are normalized against. */
  width: number;
  height: number;
}

type Envelope<T> = { success: boolean; message: string; data: T };

export const detectEdges = async (
  uploadId: string,
  signal?: AbortSignal
): Promise<DetectEdgesResult> => {
  try {
    const res = await apiJson<Envelope<DetectEdgesResult>>('/api/organize-pdf/detect-edges', {
      method: 'POST',
      body: JSON.stringify({ uploadId }),
      signal,
    });
    const data = res.data;
    if (!data?.corners) {
      return { corners: fullImageQuad(), confidence: 0, width: 0, height: 0 };
    }
    return { ...data, corners: clampQuad(data.corners) };
  } catch {
    // Detection is a suggestion — capture must never fail because of it.
    return { corners: fullImageQuad(), confidence: 0, width: 0, height: 0 };
  }
};
