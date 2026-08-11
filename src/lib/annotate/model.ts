/**
 * Annotation data model (Phase 7). PURE — no native imports, fully
 * unit-tested. All geometry is NORMALIZED 0..1 against the page image's
 * pixel grid (the CornerEditor convention): annotations survive the
 * preview→export resolution change and any letterboxing math stays in the
 * view layer. Stroke widths and font sizes are fractions of the page WIDTH
 * for the same reason. Z-order is array position (later = on top).
 */

export type AnnotationKind =
  | 'pen'
  | 'highlight'
  | 'underline'
  | 'strike'
  | 'rect'
  | 'ellipse'
  | 'arrow'
  | 'text'
  | 'note'
  | 'stamp'
  | 'date'
  | 'signature'
  | 'blur'
  | 'redact';

interface AnnotationBase {
  id: string;
  kind: AnnotationKind;
}

export interface Pt {
  x: number;
  y: number;
}

/** Freehand stroke. Sampled points stay in the model (not a baked SVG
 *  string) so display and bake can each emit a path in THEIR pixel space —
 *  scaling a normalized path via canvas transforms would distort stroke
 *  width, because x and y normalize against different page dimensions.
 *  Moves accumulate in dx/dy. Highlight renders wide + translucent with
 *  multiply blending; pen renders opaque. */
export interface PathAnnotation extends AnnotationBase {
  kind: 'pen' | 'highlight';
  points: Pt[];
  /** Post-draw translation, applied by renderer and baker alike. */
  dx: number;
  dy: number;
  color: string;
  strokeWidth: number;
  /** Stroke bounds INCLUDING dx/dy (kept in sync by moveAnnotation). */
  bounds: Rect;
}

export interface LineAnnotation extends AnnotationBase {
  kind: 'underline' | 'strike' | 'arrow';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  strokeWidth: number;
}

export interface BoxAnnotation extends AnnotationBase {
  kind: 'rect' | 'ellipse';
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  strokeWidth: number;
}

/** text = plain label; note = sticky card behind the text; stamp/date =
 *  bordered uppercase label (date defaults to today, editable). */
export interface TextAnnotation extends AnnotationBase {
  kind: 'text' | 'note' | 'stamp' | 'date';
  x: number;
  y: number;
  text: string;
  color: string;
  /** Text height as a fraction of page width. */
  fontScale: number;
}

export interface SignatureAnnotation extends AnnotationBase {
  kind: 'signature';
  x: number;
  y: number;
  /** Width as a fraction of page width; height derives from aspect. */
  w: number;
  /** Stored signature PNG height/width ratio. */
  aspect: number;
  /** Library-relative path of the signature PNG (signatures store). */
  sigRelPath: string;
}

/** blur = Gaussian over the region at bake (pixel privacy, not markup);
 *  redact = opaque black — TRUE removal because the exported page is raster. */
export interface RegionAnnotation extends AnnotationBase {
  kind: 'blur' | 'redact';
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Annotation =
  | PathAnnotation
  | LineAnnotation
  | BoxAnnotation
  | TextAnnotation
  | SignatureAnnotation
  | RegionAnnotation;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const STAMP_PRESETS = ['APPROVED', 'REJECTED', 'DRAFT', 'CONFIDENTIAL'] as const;

// Defaults, all normalized against page width.
export const DEFAULT_STROKE = 0.006;
export const HIGHLIGHT_STROKE = 0.035;
export const DEFAULT_FONT_SCALE = 0.035;
/** Estimated glyph width : height ratio for the system font — used only for
 *  hit-test/render box estimation, never for layout-critical math. */
export const TEXT_ASPECT = 0.55;
/** Default signature width as a fraction of page width. */
export const DEFAULT_SIGNATURE_W = 0.3;

let counter = 0;
/** Annotation id. Since Phase 15 these persist (draft rows, `/NM` keys in
 *  saved PDFs, exports) — the timestamp prefix keeps them unique across
 *  sessions; the counter keeps them unique within one. */
export const annotationId = (): string => {
  counter += 1;
  return `a${Date.now().toString(36)}-${counter}`;
};

/** Draft re-render throttle (Phase 17): pan events arrive at digitizer rate
 *  (120–240 Hz) but a React+Skia re-render per event buys nothing over one
 *  per frame. Points still accumulate per event in the draft ref — only the
 *  setState flush is capped. */
export const shouldFlushDraft = (nowMs: number, lastFlushMs: number, frameMs = 16): boolean =>
  nowMs - lastFlushMs >= frameMs;

/** Normalizes a drag from (x1,y1) to (x2,y2) into a positive-size rect. */
export const dragRect = (x1: number, y1: number, x2: number, y2: number): Rect => ({
  x: Math.min(x1, x2),
  y: Math.min(y1, y2),
  w: Math.abs(x2 - x1),
  h: Math.abs(y2 - y1),
});

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Estimated text box for a text-ish annotation (x,y = top-left). */
export const textBounds = (a: TextAnnotation): Rect => ({
  x: a.x,
  y: a.y,
  w: Math.max(0.02, a.text.length * a.fontScale * TEXT_ASPECT),
  h: a.fontScale * 1.4,
});

/** Bounding box of any annotation, for hit-testing and selection outlines. */
export const annotationBounds = (a: Annotation): Rect => {
  switch (a.kind) {
    case 'pen':
    case 'highlight':
      return a.bounds;
    case 'underline':
    case 'strike':
    case 'arrow':
      return dragRect(a.x1, a.y1, a.x2, a.y2);
    case 'rect':
    case 'ellipse':
    case 'blur':
    case 'redact':
      return { x: a.x, y: a.y, w: a.w, h: a.h };
    case 'text':
    case 'note':
    case 'stamp':
    case 'date':
      return textBounds(a);
    case 'signature':
      return { x: a.x, y: a.y, w: a.w, h: a.w * a.aspect };
  }
};

/** Topmost annotation whose (slop-expanded) bounds contain the point, or
 *  null. Later array entries win — they render on top. */
export const annotationAt = (
  list: Annotation[],
  x: number,
  y: number,
  slop = 0.015
): Annotation | null => {
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const b = annotationBounds(list[i]);
    if (x >= b.x - slop && x <= b.x + b.w + slop && y >= b.y - slop && y <= b.y + b.h + slop) {
      return list[i];
    }
  }
  return null;
};

/** Returns a moved copy, clamped so the annotation cannot leave the page. */
export const moveAnnotation = (a: Annotation, dx: number, dy: number): Annotation => {
  switch (a.kind) {
    case 'pen':
    case 'highlight': {
      const cdx = Math.min(Math.max(dx, -a.bounds.x), 1 - (a.bounds.x + a.bounds.w));
      const cdy = Math.min(Math.max(dy, -a.bounds.y), 1 - (a.bounds.y + a.bounds.h));
      return {
        ...a,
        dx: a.dx + cdx,
        dy: a.dy + cdy,
        bounds: { ...a.bounds, x: a.bounds.x + cdx, y: a.bounds.y + cdy },
      };
    }
    case 'underline':
    case 'strike':
    case 'arrow': {
      const b = dragRect(a.x1, a.y1, a.x2, a.y2);
      const cdx = Math.min(Math.max(dx, -b.x), 1 - (b.x + b.w));
      const cdy = Math.min(Math.max(dy, -b.y), 1 - (b.y + b.h));
      return { ...a, x1: a.x1 + cdx, y1: a.y1 + cdy, x2: a.x2 + cdx, y2: a.y2 + cdy };
    }
    case 'rect':
    case 'ellipse':
    case 'blur':
    case 'redact':
      return {
        ...a,
        x: clamp01(Math.min(a.x + dx, 1 - a.w)),
        y: clamp01(Math.min(a.y + dy, 1 - a.h)),
      };
    case 'text':
    case 'note':
    case 'stamp':
    case 'date':
      return { ...a, x: clamp01(a.x + dx), y: clamp01(a.y + dy) };
    case 'signature':
      return {
        ...a,
        x: clamp01(Math.min(a.x + dx, 1 - a.w)),
        y: clamp01(Math.min(a.y + dy, 1 - a.w * a.aspect)),
      };
  }
};

/** The two arrow-head segment endpoints for a line ending at (x2,y2). Head
 *  size is normalized; degenerate (zero-length) arrows point right. */
export const arrowHead = (
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  size = 0.02
): { hx1: number; hy1: number; hx2: number; hy2: number } => {
  let angle = Math.atan2(y2 - y1, x2 - x1);
  if (x1 === x2 && y1 === y2) angle = 0;
  const spread = Math.PI / 7;
  return {
    hx1: x2 - size * Math.cos(angle - spread),
    hy1: y2 - size * Math.sin(angle - spread),
    hx2: x2 - size * Math.cos(angle + spread),
    hy2: y2 - size * Math.sin(angle + spread),
  };
};

/** Builds an SVG path from sampled points, scaled into the caller's pixel
 *  space and offset by (dx, dy) in NORMALIZED units. Move + line segments —
 *  smoothing happens visually via round stroke joins, not path math. */
export const pointsToSvgPath = (points: Pt[], sx = 1, sy = 1, dx = 0, dy = 0): string => {
  if (points.length === 0) return '';
  const emit = (p: Pt) => `${((p.x + dx) * sx).toFixed(2)} ${((p.y + dy) * sy).toFixed(2)}`;
  const [first, ...rest] = points;
  const parts = [`M${emit(first)}`];
  for (const p of rest) {
    parts.push(`L${emit(p)}`);
  }
  return parts.join(' ');
};

/** Bounding box of sampled stroke points, padded by half the stroke width. */
export const pointsBounds = (points: Pt[], strokeWidth: number): Rect => {
  if (points.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = points[0].x;
  let minY = points[0].y;
  let maxX = points[0].x;
  let maxY = points[0].y;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = strokeWidth / 2;
  return {
    x: Math.max(0, minX - pad),
    y: Math.max(0, minY - pad),
    w: maxX - minX + strokeWidth,
    h: maxY - minY + strokeWidth,
  };
};
