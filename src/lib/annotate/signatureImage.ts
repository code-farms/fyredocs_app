/**
 * Turns a PHOTO of a signature into the same thing SignaturePad produces: a
 * transparent, bounds-cropped PNG plus its aspect (Phase 7).
 *
 * The approach is luminance → alpha keying: paper is light and ink is dark,
 * so darkness becomes opacity. That keeps the stroke's own weight and
 * anti-aliasing instead of hard-thresholding it into a jagged stencil, and it
 * means a grey pencil line survives as a grey signature rather than vanishing.
 *
 * Honest limits, worth repeating in any UI copy: this assumes dark ink on a
 * light background. A photo with heavy shadow keys imperfectly, because the
 * shadow IS darker paper — there is no way to distinguish it from ink without
 * local (rather than global) thresholding, which is out of scope here.
 *
 * The two decisions worth testing are pure and live at the top of this file;
 * everything below `keySignatureImage` is Skia glue.
 */

import type { SkImage } from '@shopify/react-native-skia';

import {
  downscaleImage,
  getSkiaModule,
  loadImage,
  makeSurface,
  skiaAvailable,
} from '@/lib/scanner/enhanceEngine';

/** Longest edge used for the histogram/bounds probe — the threshold and crop
 *  are global statistics, so a small copy answers both far cheaper. */
export const PROBE_EDGE = 400;
/** Longest edge of the saved PNG. Signatures place at ~0.3 page width, so
 *  this is generous even for a large page render. */
export const EXPORT_EDGE = 1200;

export interface InkBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Picks the luminance below which a pixel counts as ink, from a 256-bin
 * histogram (Otsu's method — maximizes between-class variance).
 *
 * Otsu rather than a fixed cut because exposure varies wildly between a
 * phone photo and a flatbed scan; the same signature can peak at 200 or at
 * 120. Returns null when the image has no meaningful split — a blank page or
 * an all-dark frame — so callers can refuse rather than "key out" everything.
 */
export const pickInkThreshold = (histogram: ArrayLike<number>, count: number): number | null => {
  if (count <= 0 || histogram.length < 256) return null;

  let sum = 0;
  for (let i = 0; i < 256; i += 1) sum += i * histogram[i];

  let sumB = 0;
  let wB = 0;
  let best = -1;
  // Otsu often has a PLATEAU of equally-good thresholds — anywhere in the
  // empty valley between the ink and paper peaks scores identically. Taking
  // the first would hug the ink peak and clip a stroke's anti-aliased edges;
  // the plateau's midpoint sits in the valley where it belongs.
  let firstBest = 0;
  let lastBest = 0;
  for (let t = 0; t < 256; t += 1) {
    wB += histogram[t];
    if (wB === 0) continue;
    const wF = count - wB;
    if (wF === 0) break;
    sumB += t * histogram[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      firstBest = t;
      lastBest = t;
    } else if (between === best) {
      lastBest = t;
    }
  }
  const threshold = Math.round((firstBest + lastBest) / 2);

  // A near-uniform image (blank paper, or an all-dark frame) produces a
  // meaningless split. Requiring real separation is what stops us from
  // "extracting" a signature out of a photo of a wall.
  if (best <= 0) return null;
  const inkPixels = countBelow(histogram, threshold);
  const inkFraction = inkPixels / count;
  if (inkFraction < 0.0005 || inkFraction > 0.6) return null;
  return threshold;
};

const countBelow = (histogram: ArrayLike<number>, threshold: number): number => {
  let n = 0;
  for (let i = 0; i <= threshold; i += 1) n += histogram[i];
  return n;
};

/** 256-bin luminance histogram over RGBA bytes. */
export const luminanceHistogram = (
  pixels: ArrayLike<number>,
  float = false
): { histogram: Uint32Array; count: number } => {
  const histogram = new Uint32Array(256);
  const count = Math.floor(pixels.length / 4);
  for (let i = 0; i < count; i += 1) {
    const r = float ? pixels[i * 4] * 255 : pixels[i * 4];
    const g = float ? pixels[i * 4 + 1] * 255 : pixels[i * 4 + 1];
    const b = float ? pixels[i * 4 + 2] * 255 : pixels[i * 4 + 2];
    const y = Math.min(255, Math.max(0, Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)));
    histogram[y] += 1;
  }
  return { histogram, count };
};

/**
 * Tightest box containing ink, in pixels, padded by `pad`. Returns null when
 * nothing qualifies — a blank photo must not produce a zero-size crop that
 * later divides by zero when computing the aspect.
 */
export const inkBounds = (
  pixels: ArrayLike<number>,
  width: number,
  height: number,
  threshold: number,
  pad = 0,
  float = false
): InkBounds | null => {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const r = float ? pixels[i] * 255 : pixels[i];
      const g = float ? pixels[i + 1] * 255 : pixels[i + 1];
      const b = float ? pixels[i + 2] * 255 : pixels[i + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lum <= threshold) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0 || maxY < 0) return null;
  const x = Math.max(0, minX - pad);
  const y = Math.max(0, minY - pad);
  return {
    x,
    y,
    w: Math.min(width, maxX + 1 + pad) - x,
    h: Math.min(height, maxY + 1 + pad) - y,
  };
};

/** Maps a probe-space box back onto the full-resolution image. */
export const scaleBounds = (b: InkBounds, factor: number): InkBounds => ({
  x: Math.floor(b.x * factor),
  y: Math.floor(b.y * factor),
  w: Math.ceil(b.w * factor),
  h: Math.ceil(b.h * factor),
});

export interface KeyedSignature {
  pngBase64: string;
  width: number;
  height: number;
}

/** Keys paper out of a photographed signature. Returns null when the image
 *  holds no recognisable ink — the caller shows that as a message, never a
 *  blank saved signature. */
export const keySignatureImage = async (uri: string): Promise<KeyedSignature | null> => {
  if (!skiaAvailable) return null;
  const { Skia, ImageFormat } = getSkiaModule();
  const image = await loadImage(uri);
  if (!image) return null;

  let probe: SkImage | null = null;
  try {
    const iw = image.width();
    probe = downscaleImage(image, PROBE_EDGE);
    if (!probe) return null;
    // downscaleImage returns the SAME image when it already fits, so the
    // probe→full factor must come from the actual sizes, not the request.
    const probeScale = probe.width() / Math.max(1, iw);
    const pixels = probe.readPixels();
    if (!pixels) return null;
    const float = pixels instanceof Float32Array;

    const { histogram, count } = luminanceHistogram(pixels, float);
    const threshold = pickInkThreshold(histogram, count);
    if (threshold === null) return null;

    const pw = probe.width();
    const ph = probe.height();
    const box = inkBounds(pixels, pw, ph, threshold, 2, float);
    if (!box || box.w <= 0 || box.h <= 0) return null;

    // Crop in FULL resolution, then scale to the export edge.
    const full = scaleBounds(box, 1 / probeScale);
    const outScale = Math.min(1, EXPORT_EDGE / Math.max(full.w, full.h));
    const outW = Math.max(1, Math.round(full.w * outScale));
    const outH = Math.max(1, Math.round(full.h * outScale));

    const surface = makeSurface(outW, outH);
    if (!surface) return null;
    try {
      const canvas = surface.getCanvas();
      // The surface is never cleared to white — that is what leaves the
      // background transparent, exactly as SignaturePad does it.
      const paint = Skia.Paint();
      paint.setAntiAlias(true);
      // Luminance → alpha: dark ink becomes opaque, paper becomes clear. The
      // colour channels are forced to the ink colour so a yellowed page or a
      // blue-ish photo cast doesn't tint the saved signature.
      paint.setColorFilter(
        Skia.ColorFilter.MakeMatrix([
          0, 0, 0, 0, 0,
          0, 0, 0, 0, 0,
          0, 0, 0, 0, 0,
          -0.2126, -0.7152, -0.0722, 0, 1,
        ])
      );
      canvas.drawImageRect(
        image,
        { x: full.x, y: full.y, width: full.w, height: full.h },
        { x: 0, y: 0, width: outW, height: outH },
        paint
      );
      const snapshot = surface.makeImageSnapshot();
      const flat = snapshot.makeNonTextureImage() ?? snapshot;
      const pngBase64 = flat.encodeToBase64(ImageFormat.PNG, 100);
      if (flat !== snapshot) flat.dispose?.();
      snapshot.dispose?.();
      return { pngBase64, width: outW, height: outH };
    } finally {
      surface.dispose?.();
    }
  } catch {
    return null;
  } finally {
    // downscaleImage may return the source itself when it already fits.
    if (probe && probe !== image) probe.dispose?.();
    image.dispose?.();
  }
};
