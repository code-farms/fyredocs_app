/**
 * Device side of the exam photo/signature resizer (the app twin of
 * fyredocs_frontend/src/lib/examImage.ts): bake EXIF orientation, crop to
 * the target aspect, and give fitToByteRange an expo-image-manipulator
 * encoder. Everything runs on the phone; nothing is uploaded.
 *
 * The byte-range search lives in the shared core (src/lib/exam/), which
 * must stay byte-identical with the web copy — don't add app code there.
 */
import { ImageManipulator, SaveFormat, type ImageRef } from 'expo-image-manipulator';

import { base64ToBytes } from '@/lib/bytes';
import { fitToByteRange, KB, type Encoder, type TargetStatus } from '@/lib/exam/targetSearch';
import { writeTempCacheFile } from '@/lib/library/files';
import { encodeJpegToCache, getSkiaModule, loadImage, makeSurface, skiaAvailable } from '@/lib/scanner/enhanceEngine';

export class ExamImageError extends Error {}

export interface ExamTarget {
  width: number;
  height: number;
  minKB: number;
  maxKB: number;
}

export interface ExamResizeResult {
  uri: string;
  width: number;
  height: number;
  bytes: number;
  status: TargetStatus;
}

export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/** Same maths as the web: the largest `aspect` rect, slid by `position` (0–1) like contentPosition. */
export const cropRect = (srcW: number, srcH: number, aspect: number, position = 0.5): CropRect => {
  const p = Math.min(1, Math.max(0, position));
  if (srcW / srcH > aspect) {
    const sw = srcH * aspect;
    return { sx: (srcW - sw) * p, sy: 0, sw, sh: srcH };
  }
  const sh = srcW / aspect;
  return { sx: 0, sy: (srcH - sh) * p, sw: srcW, sh };
};

/** Integer crop that never leaves the image (the native crop rejects out-of-bounds rects). */
export const toPixelCrop = (c: CropRect, srcW: number, srcH: number) => {
  const originX = Math.min(Math.max(0, Math.floor(c.sx)), srcW - 1);
  const originY = Math.min(Math.max(0, Math.floor(c.sy)), srcH - 1);
  return {
    originX,
    originY,
    width: Math.max(1, Math.min(Math.round(c.sw), srcW - originX)),
    height: Math.max(1, Math.min(Math.round(c.sh), srcH - originY)),
  };
};

export const MAX_CUSTOM_DIM = 4000;

/** Validates the custom-size form (same rules as the web page). */
export const parseCustomTarget = (c: { width: string; height: string; minKB: string; maxKB: string }): ExamTarget | string => {
  const [width, height, minKB, maxKB] = [c.width, c.height, c.minKB, c.maxKB].map(Number);
  if (![width, height].every((n) => Number.isInteger(n) && n >= 10 && n <= MAX_CUSTOM_DIM)) {
    return `Width and height must be whole numbers between 10 and ${MAX_CUSTOM_DIM} px.`;
  }
  if (!(minKB >= 0) || !(maxKB > 0) || minKB >= maxKB) return 'Max KB must be greater than min KB.';
  return { width, height, minKB, maxKB };
};

const isPng = (uri: string, mimeType?: string): boolean =>
  (mimeType ?? '').toLowerCase() === 'image/png' || /\.png$/i.test(uri.split('?')[0]);

/** Throws ExamImageError with a message fit for the user when the file can't be used. */
export const assertUsableImage = (name: string, mimeType?: string): void => {
  if (/\.(heic|heif)$/i.test(name) || /heic|heif/i.test(mimeType ?? '')) {
    throw new ExamImageError('HEIC photos are not supported yet. Pick a JPG, or set the camera to "Most Compatible".');
  }
  if (mimeType && !mimeType.startsWith('image/')) throw new ExamImageError('Please pick an image (JPG, PNG or WebP).');
};

/**
 * Transparent PNG signatures turn black when saved as JPEG. Draw them on
 * white with Skia first. Without Skia (Expo Go) the original is used.
 */
const flattenOnWhite = async (uri: string): Promise<string> => {
  if (!skiaAvailable) return uri;
  const image = await loadImage(uri);
  if (!image) return uri;
  try {
    const surface = makeSurface(image.width(), image.height());
    if (!surface) return uri;
    try {
      const { Skia } = getSkiaModule();
      const canvas = surface.getCanvas();
      canvas.clear(Skia.Color('white'));
      canvas.drawImage(image, 0, 0);
      const snapshot = surface.makeImageSnapshot();
      const flat = snapshot.makeNonTextureImage() ?? snapshot;
      const baked = await encodeJpegToCache(flat, `exam-flat-${Date.now()}.jpg`);
      if (flat !== snapshot) flat.dispose?.();
      snapshot.dispose?.();
      return baked?.uri ?? uri;
    } finally {
      surface.dispose?.();
    }
  } finally {
    image.dispose?.();
  }
};

/** Each call resizes the (already cropped) ref and encodes JPEG at `quality`. */
export const makeEncoder = (cropped: ImageRef, width: number, height: number): Encoder => async (scale, quality) => {
  const ref = await ImageManipulator.manipulate(cropped)
    .resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) })
    .renderAsync();
  try {
    const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: quality, base64: true });
    if (!saved.base64) throw new ExamImageError('The image could not be encoded.');
    return { bytes: base64ToBytes(saved.base64) };
  } finally {
    ref.release?.();
  }
};

/**
 * Resize a picked image to the exact pixel size and into the KB range, and
 * write it to the cache as `fyredocs-<label>.jpg` for sharing.
 */
export const resizeForExam = async (
  input: { uri: string; name: string; mimeType?: string },
  target: ExamTarget,
  position: number,
  label: string
): Promise<ExamResizeResult> => {
  assertUsableImage(input.name, input.mimeType);
  const source = isPng(input.uri, input.mimeType) ? await flattenOnWhite(input.uri) : input.uri;

  let prepared: ImageRef;
  try {
    // Rendering once bakes EXIF orientation, so width/height are the real ones.
    prepared = await ImageManipulator.manipulate(source).renderAsync();
  } catch {
    throw new ExamImageError(`${input.name} couldn't be read as an image.`);
  }
  const crop = toPixelCrop(
    cropRect(prepared.width, prepared.height, target.width / target.height, position),
    prepared.width,
    prepared.height
  );
  const cropped = await ImageManipulator.manipulate(prepared).crop(crop).renderAsync();
  prepared.release?.();
  try {
    const r = await fitToByteRange(
      makeEncoder(cropped, target.width, target.height),
      { minBytes: target.minKB * KB, maxBytes: target.maxKB * KB },
      { allowDownscale: false }
    );
    const uri = writeTempCacheFile(`fyredocs-${label}.jpg`, r.bytes);
    return {
      uri,
      width: Math.max(1, Math.round(target.width * r.scale)),
      height: Math.max(1, Math.round(target.height * r.scale)),
      bytes: r.bytes.length,
      status: r.status,
    };
  } finally {
    cropped.release?.();
  }
};

/** "18.4 KB" — portals count 1 KB as 1024 bytes. */
export const formatKB = (bytes: number): string => `${(bytes / KB).toFixed(1)} KB`;
