/**
 * Image-input normalization for the on-device PDF writer (Phase 14). Kept
 * OUT of writer.ts so that module stays pure-Node testable. pdf-lib can only
 * embed JPG/PNG: PNGs pass through lossless (the quality tier doesn't
 * apply); everything else — JPEG (re-render also bakes EXIF orientation),
 * WebP, iOS HEIC, unknown — renders to JPEG at the chosen tier via
 * expo-image-manipulator (the scanner's EXIF-bake precedent).
 */

import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { captureJpegQuality, type Preferences } from '@/lib/preferences';
import type { NormalizedImage } from '@/lib/pdf/writer';

export type ImageQualityTier = Preferences['cameraQuality'];

/** One conversion point per tier — deliberately the same map as capture
 *  quality (standard .85 / high .92 / max .95), so "quality" means the same
 *  thing across the scanner and the PDF writer. */
export const jpegQualityForTier = (tier: ImageQualityTier): number => captureJpegQuality(tier);

const base64ToBytes = (b64: string): Uint8Array => {
  const bin = globalThis.atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
};

const isPng = (uri: string, mimeType?: string): boolean => {
  const mime = (mimeType ?? '').toLowerCase();
  if (mime) return mime === 'image/png';
  return /\.png$/i.test(uri.split('?')[0]);
};

const renderTo = async (
  uri: string,
  format: SaveFormat,
  compress: number
): Promise<Uint8Array> => {
  const rendered = await ImageManipulator.manipulate(uri).renderAsync();
  const saved = await rendered.saveAsync({ format, compress, base64: true });
  if (saved.base64) return base64ToBytes(saved.base64);
  return new File(saved.uri).bytes();
};

/** Bytes ready for pdf-lib's embedPng/embedJpg, whatever the input was. */
export const normalizeImageForEmbed = async (
  uri: string,
  mimeType: string | undefined,
  tier: ImageQualityTier
): Promise<NormalizedImage> => {
  if (isPng(uri, mimeType)) {
    try {
      // Lossless passthrough (modern File reads file:// directly).
      return { bytes: await new File(uri).bytes(), format: 'png' };
    } catch {
      // content:// or otherwise unreadable — re-render, still lossless PNG.
      return { bytes: await renderTo(uri, SaveFormat.PNG, 1), format: 'png' };
    }
  }
  return { bytes: await renderTo(uri, SaveFormat.JPEG, jpegQualityForTier(tier)), format: 'jpg' };
};

/** Longest edge for AI page images (Phase 23 §3): legible for extraction,
 *  and small enough that two fit ai-service's 1.5 MB-per-image cap. */
export const AI_IMAGE_MAX_EDGE = 1600;
const AI_IMAGE_QUALITY = 0.7;

/** Any local image → a downscaled JPEG data URL for /api/ai/extract.
 *  Never upscales: unknown dimensions are read from a first render (the
 *  render also bakes EXIF orientation, so its size is the real one). */
export const imageDataUrlForAi = async (uri: string, width?: number, height?: number): Promise<string> => {
  let ref = await ImageManipulator.manipulate(uri).renderAsync();
  const w = width ?? ref.width;
  const h = height ?? ref.height;
  if (Math.max(w, h) > AI_IMAGE_MAX_EDGE) {
    ref = await ImageManipulator.manipulate(ref)
      .resize(w >= h ? { width: AI_IMAGE_MAX_EDGE } : { height: AI_IMAGE_MAX_EDGE })
      .renderAsync();
  }
  const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: AI_IMAGE_QUALITY, base64: true });
  if (!saved.base64) throw new Error('image encode failed');
  return `data:image/jpeg;base64,${saved.base64}`;
};
