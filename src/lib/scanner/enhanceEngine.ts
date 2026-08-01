/**
 * Skia-backed rendering engine for the enhance step: computes per-page
 * auto-enhance parameters, renders filtered previews, and bakes filtered
 * full-res JPEGs for upload.
 *
 * Skia is a native module absent from Expo Go, so it is required defensively
 * (same pattern as src/lib/scanner/native.ts): when unavailable, every entry
 * point returns null and the scanner keeps its pre-filter behavior.
 *
 * Resolution policy (preview/export parity): the unsharp sample offset and
 * the background-blur sigma are both expressed as fractions of the long edge
 * — a 1600px preview and a 4096px export then look identical, and normalized
 * crop corners survive the downscale untouched.
 */

import * as FileSystem from 'expo-file-system/legacy';

import type { SkImage, SkRuntimeEffect, SkSurface } from '@shopify/react-native-skia';

import {
  AutoEnhanceParams,
  GRADE_SKSL,
  PageEnhancement,
  flattenGradeUniforms,
  needsBackground,
  resolveGradeUniforms,
} from './filters';

type Skia = typeof import('@shopify/react-native-skia');

let skiaMod: Skia | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('@shopify/react-native-skia') as Partial<Skia> | undefined;
  if (mod?.Skia?.RuntimeEffect && mod?.Skia?.Surface) {
    skiaMod = mod as Skia;
  }
} catch {
  skiaMod = null;
}

/** True when Skia (on-device filters) is available in this runtime. */
export const skiaAvailable = skiaMod !== null;

/** Returns the Skia module, or throws if unavailable. */
export const getSkiaModule = (): Skia => {
  if (!skiaMod) throw new Error('Skia unavailable in this runtime');
  return skiaMod;
};

// ─── Resolution policy ───────────────────────────────────────────────────────

/** Export cap: ≥300 DPI for A4 and inside the 4096 min-spec GPU texture limit. */
const EXPORT_MAX_EDGE = 4096;
/** Preview working resolution — plenty for phone screens, cheap to grade live. */
export const PREVIEW_MAX_EDGE = 1600;
/** Long edge for filter-strip thumbnails. */
export const THUMB_EDGE = 160;
/** Reference long edge the sharpen offset is calibrated against. */
const SHARPEN_REF_EDGE = 1200;
/** Background (illumination) estimate blur sigma as a fraction of long edge. */
const BG_SIGMA_FRAC = 1 / 40;
/** Noise-reduction pre-pass sigma as a fraction of long edge (subtle). */
const NOISE_SIGMA_FRAC = 1 / 1600;
/** Snapshot edge used for the auto-enhance histogram. */
const AUTO_PARAMS_EDGE = 256;

/** Unsharp sample offset in destination pixels for a given long edge. */
export const sharpenStepFor = (longEdge: number): number =>
  Math.max(1, longEdge / SHARPEN_REF_EDGE);

/** Background blur sigma in destination pixels for a given long edge. */
export const backgroundSigmaFor = (longEdge: number): number => longEdge * BG_SIGMA_FRAC;

// ─── Primitives ──────────────────────────────────────────────────────────────

/** Decodes a local file into an SkImage; null when Skia or the file is unusable. */
export const loadImage = async (uri: string): Promise<SkImage | null> => {
  if (!skiaMod) return null;
  const { Skia } = skiaMod;
  const data = await Skia.Data.fromURI(uri);
  const image = Skia.Image.MakeImageFromEncoded(data);
  data.dispose();
  return image;
};

/**
 * Offscreen surface with raster fallback: MakeOffscreen returns null on GPUs
 * that reject the size (or in constrained environments), and a slow-but-
 * correct CPU raster surface is better than a failed bake.
 */
export const makeSurface = (w: number, h: number): SkSurface | null => {
  const { Skia } = getSkiaModule();
  return Skia.Surface.MakeOffscreen(w, h) ?? Skia.Surface.Make(w, h);
};

const fitWithin = (w: number, h: number, maxEdge: number): { w: number; h: number } => {
  const long = Math.max(w, h);
  if (long <= maxEdge) return { w, h };
  const scale = maxEdge / long;
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
};

/** Draws `image` scaled into a fresh w×h snapshot, optionally blurred. */
const renderResized = (image: SkImage, w: number, h: number, blurSigma = 0): SkImage | null => {
  const { Skia, TileMode } = getSkiaModule();
  const surface = makeSurface(w, h);
  if (!surface) return null;
  const canvas = surface.getCanvas();
  const paint = Skia.Paint();
  if (blurSigma > 0) {
    paint.setImageFilter(Skia.ImageFilter.MakeBlur(blurSigma, blurSigma, TileMode.Clamp, null));
  }
  const src = Skia.XYWHRect(0, 0, image.width(), image.height());
  const dst = Skia.XYWHRect(0, 0, w, h);
  canvas.drawImageRect(image, src, dst, paint);
  const snapshot = surface.makeImageSnapshot();
  // GPU-backed snapshots can't outlive their surface — detach to a plain image.
  const detached = snapshot.makeNonTextureImage() ?? snapshot;
  surface.dispose();
  return detached;
};

/** Downscales so the long edge is ≤ maxEdge (returns the input if it already is). */
export const downscaleImage = (image: SkImage, maxEdge: number): SkImage | null => {
  const { w, h } = fitWithin(image.width(), image.height(), maxEdge);
  if (w === image.width() && h === image.height()) return image;
  return renderResized(image, w, h);
};

/**
 * Illumination estimate for flat-field division: the image blurred so hard
 * that content disappears and only lighting gradients remain.
 */
export const makeBackgroundImage = (image: SkImage): SkImage | null => {
  const long = Math.max(image.width(), image.height());
  return renderResized(image, image.width(), image.height(), backgroundSigmaFor(long));
};

let cachedEffect: SkRuntimeEffect | null = null;

/** Compiles (once) and returns the grade shader effect. */
export const getGradeEffect = (): SkRuntimeEffect => {
  if (cachedEffect) return cachedEffect;
  const { Skia } = getSkiaModule();
  const effect = Skia.RuntimeEffect.Make(GRADE_SKSL);
  if (!effect) throw new Error('Failed to compile grade shader');
  cachedEffect = effect;
  return effect;
};

// ─── Auto-enhance parameters ─────────────────────────────────────────────────

/**
 * Histogram pass on a small snapshot: black point = p1 of luminance, gains =
 * white-point stretch from p99 of each channel. Gains are clamped so a page
 * with no true white (a photo, a colored flyer) is brightened gently instead
 * of blown out.
 */
export const computeAutoParams = async (uri: string): Promise<AutoEnhanceParams | null> => {
  if (!skiaMod) return null;
  const image = await loadImage(uri);
  if (!image) return null;
  try {
    const { w, h } = fitWithin(image.width(), image.height(), AUTO_PARAMS_EDGE);
    // renderResized always allocates a fresh snapshot, so `small` is always
    // ours to dispose in the inner finally.
    const small = renderResized(image, w, h);
    if (!small) return null;
    try {
      const pixels = small.readPixels();
      if (!pixels) return null;
      const toByte =
        pixels instanceof Float32Array ? (v: number) => Math.round(v * 255) : (v: number) => v;

      const histR = new Uint32Array(256);
      const histG = new Uint32Array(256);
      const histB = new Uint32Array(256);
      const histY = new Uint32Array(256);
      const count = Math.floor(pixels.length / 4);
      for (let i = 0; i < count; i += 1) {
        const r = toByte(pixels[i * 4]);
        const g = toByte(pixels[i * 4 + 1]);
        const b = toByte(pixels[i * 4 + 2]);
        histR[r] += 1;
        histG[g] += 1;
        histB[b] += 1;
        histY[Math.min(255, Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b))] += 1;
      }
      const percentile = (hist: Uint32Array, p: number): number => {
        const target = count * p;
        let cum = 0;
        for (let i = 0; i < 256; i += 1) {
          cum += hist[i];
          if (cum >= target) return i;
        }
        return 255;
      };

      const gain = (white: number) => Math.min(1.6, Math.max(1, 255 / Math.max(64, white)));
      const black = Math.min(0.25, percentile(histY, 0.01) / 255);
      return {
        gains: [
          gain(percentile(histR, 0.99)),
          gain(percentile(histG, 0.99)),
          gain(percentile(histB, 0.99)),
        ],
        black,
      };
    } finally {
      small.dispose();
    }
  } finally {
    image.dispose();
  }
};

// ─── Filtered rendering & export ─────────────────────────────────────────────

/**
 * Renders `image` through the grade shader into a fresh snapshot. `background`
 * is required only when the enhancement flattens illumination; passing the
 * image itself as a stand-in would defeat the division, so it is built here
 * when needed and the caller doesn't have to care.
 */
export const renderFiltered = (
  image: SkImage,
  enhancement: PageEnhancement,
  auto: AutoEnhanceParams | undefined
): SkImage | null => {
  const skia = getSkiaModule();
  const { Skia, TileMode, FilterMode, MipmapMode } = skia;

  const w = image.width();
  const h = image.height();
  const long = Math.max(w, h);

  // Flip is an input pre-pass ON PURPOSE (not a canvas CTM under drawPaint):
  // mirroring the pixels first means the illumination estimate below is built
  // from the already-flipped image, so every later coordinate agrees.
  const oriented = enhancement.flipH ? renderMirroredH(image) : image;
  if (!oriented) return null;

  // Noise reduction is a gentle pre-blur of the input itself.
  const base = enhancement.noiseReduction
    ? renderResized(oriented, w, h, Math.max(0.5, long * NOISE_SIGMA_FRAC))
    : oriented;
  if (!base) {
    if (oriented !== image) oriented.dispose();
    return null;
  }
  if (base !== oriented && oriented !== image) oriented.dispose();

  const background = needsBackground(enhancement) ? makeBackgroundImage(base) : null;

  const surface = makeSurface(w, h);
  if (!surface) {
    if (base !== image) base.dispose();
    background?.dispose();
    return null;
  }

  try {
    const uniforms = resolveGradeUniforms(enhancement, auto, sharpenStepFor(long));
    const baseShader = base.makeShaderOptions(
      TileMode.Clamp,
      TileMode.Clamp,
      FilterMode.Linear,
      MipmapMode.None
    );
    const bgShader = (background ?? base).makeShaderOptions(
      TileMode.Clamp,
      TileMode.Clamp,
      FilterMode.Linear,
      MipmapMode.None
    );
    const shader = getGradeEffect().makeShaderWithChildren(flattenGradeUniforms(uniforms), [
      baseShader,
      bgShader,
    ]);
    const paint = Skia.Paint();
    paint.setShader(shader);
    surface.getCanvas().drawPaint(paint);
    const snapshot = surface.makeImageSnapshot();
    return snapshot.makeNonTextureImage() ?? snapshot;
  } finally {
    surface.dispose();
    if (base !== image) base.dispose();
    background?.dispose();
  }
};

/** Horizontal mirror of an image into a fresh snapshot. */
const renderMirroredH = (image: SkImage): SkImage | null => {
  const { Skia } = getSkiaModule();
  const w = image.width();
  const h = image.height();
  const surface = makeSurface(w, h);
  if (!surface) return null;
  const canvas = surface.getCanvas();
  canvas.scale(-1, 1);
  canvas.translate(-w, 0);
  canvas.drawImageRect(image, Skia.XYWHRect(0, 0, w, h), Skia.XYWHRect(0, 0, w, h), Skia.Paint());
  const snapshot = surface.makeImageSnapshot();
  const detached = snapshot.makeNonTextureImage() ?? snapshot;
  surface.dispose();
  return detached;
};

export interface BakedImage {
  uri: string;
  width: number;
  height: number;
  size: number;
}

/**
 * Bakes the page's enhancement into a JPEG in the cache directory and returns
 * its file info, or null when Skia is unavailable or any stage fails (callers
 * fall back to the original upload — a scan must never be lost to a filter).
 */
export const exportFilteredJpeg = async (
  pageId: string,
  uri: string,
  enhancement: PageEnhancement,
  auto: AutoEnhanceParams | undefined
): Promise<BakedImage | null> => {
  if (!skiaMod) return null;

  const fullRes = await loadImage(uri);
  if (!fullRes) return null;

  let working: SkImage | null = null;
  let filtered: SkImage | null = null;
  try {
    working = downscaleImage(fullRes, EXPORT_MAX_EDGE);
    if (!working) return null;
    filtered = renderFiltered(working, enhancement, auto);
    if (!filtered) return null;

    return await encodeJpegToCache(filtered, `enhanced_${pageId}_${Date.now()}.jpg`);
  } finally {
    filtered?.dispose();
    if (working && working !== fullRes) working.dispose();
    fullRes.dispose();
  }
};

/** Encodes an SkImage as JPEG into the cache dir; shared bake/export tail. */
export const encodeJpegToCache = async (image: SkImage, fileName: string): Promise<BakedImage | null> => {
  const { ImageFormat } = getSkiaModule();
  const base64 = image.encodeToBase64(ImageFormat.JPEG, 92);
  if (!base64) return null;

  const outUri = `${FileSystem.cacheDirectory}${fileName}`;
  await FileSystem.writeAsStringAsync(outUri, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const info = await FileSystem.getInfoAsync(outUri);
  return {
    uri: outUri,
    width: image.width(),
    height: image.height(),
    size: info.exists && typeof info.size === 'number' ? info.size : 0,
  };
};

/**
 * Renders a blank white page (A4 aspect at ~150dpi by default) into the
 * cache dir — the "Add blank page" source in the page editor. Null when
 * Skia is unavailable (the UI hides the affordance in Expo Go).
 */
export const makeBlankPageJpeg = async (w = 1240, h = 1754): Promise<BakedImage | null> => {
  if (!skiaMod) return null;
  const { Skia } = skiaMod;
  const surface = makeSurface(w, h);
  if (!surface) return null;
  const paint = Skia.Paint();
  paint.setColor(Skia.Color('white'));
  surface.getCanvas().drawPaint(paint);
  const snapshot = surface.makeImageSnapshot();
  const image = snapshot.makeNonTextureImage() ?? snapshot;
  surface.dispose();
  try {
    return await encodeJpegToCache(image, `blank_${Date.now()}.jpg`);
  } finally {
    image.dispose();
  }
};
