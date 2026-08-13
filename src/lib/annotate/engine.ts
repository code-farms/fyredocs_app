/**
 * Annotation bake engine (Phase 7). Renders a page image + its annotations
 * offscreen at FULL page resolution and encodes the flattened result — the
 * imperative half of the editor (the live view is the declarative <Canvas>
 * in the annotate screens, per the EnhancePreview split).
 *
 * Redaction correctness lives here: 'redact' regions are painted opaque onto
 * the pixels, and the exported page IS pixels — nothing of the original
 * remains underneath. 'blur' is a Gaussian over the region (privacy, not
 * markup). Skia-gated like every bake path (skiaAvailable).
 */

import type { SkCanvas, SkFont, SkImage, SkTypeface } from '@shopify/react-native-skia';

import {
  encodeJpegToCache,
  getSkiaModule,
  loadImage,
  makeSurface,
  skiaAvailable,
  type BakedImage,
} from '@/lib/scanner/enhanceEngine';
import { toAbsoluteUri } from '@/lib/library/files';
import { NOTE_FILL, REDACT_FILL } from './inkColors';
import {
  arrowHead,
  pointsToSvgPath,
  textBounds,
  type Annotation,
  type PathAnnotation,
  type TextAnnotation,
} from './model';

export { skiaAvailable };

/** Blur strength as a fraction of page width — strong enough that 150 dpi
 *  text is unreadable in the flattened output. */
const BLUR_SIGMA_FRAC = 0.012;

let typefaceCache: SkTypeface | null | undefined;

/** System typeface for baked text; null when the platform match fails —
 *  callers skip text rendering rather than crash (skiaAvailable pattern). */
const systemTypeface = (): SkTypeface | null => {
  if (typefaceCache !== undefined) return typefaceCache;
  try {
    const { Skia, FontStyle } = getSkiaModule();
    typefaceCache = Skia.FontMgr.System().matchFamilyStyle('sans-serif', FontStyle.Normal) ?? null;
  } catch {
    typefaceCache = null;
  }
  return typefaceCache;
};

const drawPathAnnotation = (canvas: SkCanvas, a: PathAnnotation, W: number, H: number) => {
  const { Skia, PaintStyle, StrokeCap, StrokeJoin, BlendMode } = getSkiaModule();
  // Points denormalize straight into pixel space — a matrix scale would
  // distort stroke width because W and H scale differently.
  const path = Skia.Path.MakeFromSVGString(pointsToSvgPath(a.points, W, H, a.dx, a.dy));
  if (!path) return;

  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setStyle(PaintStyle.Stroke);
  paint.setStrokeCap(StrokeCap.Round);
  paint.setStrokeJoin(StrokeJoin.Round);
  paint.setStrokeWidth(a.strokeWidth * W);
  paint.setColor(Skia.Color(a.color));
  if (a.kind === 'highlight') {
    paint.setAlphaf(0.4);
    paint.setBlendMode(BlendMode.Multiply);
  }
  canvas.drawPath(path, paint);
};

const drawTextAnnotation = (
  canvas: SkCanvas,
  a: TextAnnotation,
  W: number,
  H: number,
  font: SkFont
) => {
  const { Skia, PaintStyle } = getSkiaModule();
  const fontSize = a.fontScale * W;
  const label = a.kind === 'stamp' || a.kind === 'date' ? a.text.toUpperCase() : a.text;
  const b = textBounds(a, H / W);
  const px = a.x * W;
  const py = a.y * H;
  const pad = fontSize * 0.35;

  if (a.kind === 'note') {
    const fill = Skia.Paint();
    fill.setAntiAlias(true);
    fill.setColor(Skia.Color(NOTE_FILL));
    canvas.drawRRect(
      {
        rect: { x: px - pad, y: py - pad, width: b.w * W + pad * 2, height: b.h * H + pad * 2 },
        rx: pad,
        ry: pad,
      },
      fill
    );
  }
  if (a.kind === 'stamp' || a.kind === 'date') {
    const border = Skia.Paint();
    border.setAntiAlias(true);
    border.setStyle(PaintStyle.Stroke);
    border.setStrokeWidth(Math.max(2, fontSize * 0.1));
    border.setColor(Skia.Color(a.color));
    canvas.drawRect(
      { x: px - pad, y: py - pad, width: b.w * W + pad * 2, height: b.h * H + pad * 2 },
      border
    );
  }

  const textPaint = Skia.Paint();
  textPaint.setAntiAlias(true);
  textPaint.setColor(Skia.Color(a.color));
  // y is the annotation's top edge; drawText wants a baseline.
  canvas.drawText(label, px, py + fontSize, textPaint, font);
};

/** Draws every annotation onto the canvas in array (z-) order. Exposed for
 *  the live preview snapshot path as well as the bake. */
export const drawAnnotations = (
  canvas: SkCanvas,
  annotations: Annotation[],
  W: number,
  H: number,
  base: SkImage,
  signatureImages: Map<string, SkImage>
): void => {
  const { Skia, PaintStyle, StrokeCap, TileMode } = getSkiaModule();
  const typeface = systemTypeface();
  const font = typeface ? Skia.Font(typeface, 1) : null;

  for (const a of annotations) {
    // Custom ink alpha (Phase 7) applies to the WHOLE annotation, including
    // multi-paint ones like a stamp's border + label, so it goes on a layer
    // rather than on each paint. Highlight keeps its own baked 0.4.
    const alpha = a.kind === 'highlight' ? 1 : 'opacity' in a ? (a.opacity ?? 1) : 1;
    const layered = alpha < 1;
    if (layered) {
      const layerPaint = Skia.Paint();
      layerPaint.setAlphaf(Math.max(0, alpha));
      canvas.saveLayer(layerPaint);
    }
    switch (a.kind) {
      case 'pen':
      case 'highlight':
        drawPathAnnotation(canvas, a, W, H);
        break;
      case 'underline':
      case 'strike':
      case 'arrow': {
        const paint = Skia.Paint();
        paint.setAntiAlias(true);
        paint.setStyle(PaintStyle.Stroke);
        paint.setStrokeCap(StrokeCap.Round);
        paint.setStrokeWidth(a.strokeWidth * W);
        paint.setColor(Skia.Color(a.color));
        canvas.drawLine(a.x1 * W, a.y1 * H, a.x2 * W, a.y2 * H, paint);
        if (a.kind === 'arrow') {
          const h = arrowHead(a.x1, a.y1, a.x2, a.y2);
          canvas.drawLine(a.x2 * W, a.y2 * H, h.hx1 * W, h.hy1 * H, paint);
          canvas.drawLine(a.x2 * W, a.y2 * H, h.hx2 * W, h.hy2 * H, paint);
        }
        break;
      }
      case 'rect':
      case 'ellipse': {
        const paint = Skia.Paint();
        paint.setAntiAlias(true);
        paint.setStyle(PaintStyle.Stroke);
        paint.setStrokeWidth(a.strokeWidth * W);
        paint.setColor(Skia.Color(a.color));
        const rect = { x: a.x * W, y: a.y * H, width: a.w * W, height: a.h * H };
        if (a.kind === 'rect') canvas.drawRect(rect, paint);
        else canvas.drawOval(rect, paint);
        break;
      }
      case 'text':
      case 'note':
      case 'stamp':
      case 'date': {
        if (!font || !typeface) break; // no system typeface — degrade, never crash
        const sized = Skia.Font(typeface, a.fontScale * W);
        drawTextAnnotation(canvas, a, W, H, sized);
        break;
      }
      case 'signature': {
        const img = signatureImages.get(a.sigRelPath);
        if (!img) break;
        const paint = Skia.Paint();
        paint.setAntiAlias(true);
        const dest = {
          x: a.x * W,
          y: a.y * H,
          width: a.w * W,
          height: a.w * a.aspect * W,
        };
        // Same centre-origin rotation the preview applies via <Group
        // transform>, so bake and canvas stay visually equivalent.
        if (a.rotation) {
          canvas.save();
          canvas.rotate(a.rotation, dest.x + dest.width / 2, dest.y + dest.height / 2);
        }
        canvas.drawImageRect(
          img,
          { x: 0, y: 0, width: img.width(), height: img.height() },
          dest,
          paint
        );
        if (a.rotation) canvas.restore();
        break;
      }
      case 'blur': {
        // Re-draw the base clipped to the region through a Gaussian — the
        // blurred pixels replace the originals in the flattened output.
        const sigma = BLUR_SIGMA_FRAC * W;
        const paint = Skia.Paint();
        paint.setImageFilter(Skia.ImageFilter.MakeBlur(sigma, sigma, TileMode.Clamp, null));
        canvas.save();
        canvas.clipRect({ x: a.x * W, y: a.y * H, width: a.w * W, height: a.h * H }, 1, false);
        canvas.drawImage(base, 0, 0, paint);
        canvas.restore();
        break;
      }
      case 'redact': {
        const paint = Skia.Paint();
        paint.setColor(Skia.Color(REDACT_FILL));
        canvas.drawRect({ x: a.x * W, y: a.y * H, width: a.w * W, height: a.h * H }, paint);
        break;
      }
    }
    if (layered) canvas.restore();
  }
};

/** Loads every signature PNG referenced by the annotations, keyed by relPath. */
export const loadSignatureImages = async (
  annotations: Annotation[]
): Promise<Map<string, SkImage>> => {
  const out = new Map<string, SkImage>();
  for (const a of annotations) {
    if (a.kind !== 'signature' || out.has(a.sigRelPath)) continue;
    const img = await loadImage(toAbsoluteUri(a.sigRelPath));
    if (img) out.set(a.sigRelPath, img);
  }
  return out;
};

/**
 * Flattens one page: base image + annotations → JPEG in the cache dir at the
 * base image's full resolution. Null when Skia is unavailable or the base
 * fails to decode; signature images the caller couldn't load are skipped.
 */
export const flattenPage = async (
  baseUri: string,
  annotations: Annotation[],
  fileName: string
): Promise<BakedImage | null> => {
  if (!skiaAvailable) return null;
  const base = await loadImage(baseUri);
  if (!base) return null;

  const signatureImages = await loadSignatureImages(annotations);
  const W = base.width();
  const H = base.height();
  const surface = makeSurface(W, H);
  if (!surface) {
    base.dispose();
    return null;
  }

  try {
    const canvas = surface.getCanvas();
    canvas.drawImage(base, 0, 0);
    drawAnnotations(canvas, annotations, W, H, base, signatureImages);
    const snapshot = surface.makeImageSnapshot();
    const detached = snapshot.makeNonTextureImage() ?? snapshot;
    try {
      return await encodeJpegToCache(detached, fileName);
    } finally {
      if (detached !== snapshot) detached.dispose();
      snapshot.dispose();
    }
  } finally {
    surface.dispose();
    base.dispose();
    for (const img of signatureImages.values()) img.dispose();
  }
};
