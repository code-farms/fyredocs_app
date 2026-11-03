/**
 * Quad geometry for the document scanner: normalized corner handling and
 * document-size classification. Mirrors the backend contract — corners are
 * 0..1 relative to the decoded pixel grid, ordered TL/TR/BR/BL.
 */

export interface QuadPoint {
  x: number;
  y: number;
}

export interface Quad {
  tl: QuadPoint;
  tr: QuadPoint;
  br: QuadPoint;
  bl: QuadPoint;
}

export type DocSize = 'a4' | 'letter' | 'id' | 'card' | 'auto';

/** The full-image quad — fallback when nothing was detected. */
export const fullImageQuad = (): Quad => ({
  tl: { x: 0, y: 0 },
  tr: { x: 1, y: 0 },
  br: { x: 1, y: 1 },
  bl: { x: 0, y: 1 },
});

export const isFullImageQuad = (q: Quad): boolean =>
  q.tl.x === 0 && q.tl.y === 0 && q.tr.x === 1 && q.tr.y === 0 &&
  q.br.x === 1 && q.br.y === 1 && q.bl.x === 0 && q.bl.y === 1;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export const clampQuad = (q: Quad): Quad => ({
  tl: { x: clamp01(q.tl.x), y: clamp01(q.tl.y) },
  tr: { x: clamp01(q.tr.x), y: clamp01(q.tr.y) },
  br: { x: clamp01(q.br.x), y: clamp01(q.br.y) },
  bl: { x: clamp01(q.bl.x), y: clamp01(q.bl.y) },
});

const dist = (a: QuadPoint, b: QuadPoint) => Math.hypot(b.x - a.x, b.y - a.y);

/**
 * Mirrors a quad across the vertical axis, preserving TL/TR/BR/BL role
 * order: x coordinates flip AND the left/right corner roles swap (tl↔tr,
 * bl↔br), so the quad stays correctly ordered against a horizontally
 * flipped image. Used when a page's enhancement bakes flipH — the corners
 * were detected on the UNflipped pixels and must follow the mirror.
 */
export const mirrorQuadH = (q: Quad): Quad => ({
  tl: { x: 1 - q.tr.x, y: q.tr.y },
  tr: { x: 1 - q.tl.x, y: q.tl.y },
  br: { x: 1 - q.bl.x, y: q.bl.y },
  bl: { x: 1 - q.br.x, y: q.br.y },
});

/**
 * Shrinks a quad toward its centroid by `fraction` of each corner's distance.
 * Border cleanup uses this instead of touching pixels: pulling the crop in by
 * ~2% removes the dark sliver of background that survives edge detection.
 */
export const insetQuad = (q: Quad, fraction: number): Quad => {
  const cx = (q.tl.x + q.tr.x + q.br.x + q.bl.x) / 4;
  const cy = (q.tl.y + q.tr.y + q.br.y + q.bl.y) / 4;
  const pull = (p: QuadPoint): QuadPoint => ({
    x: p.x + (cx - p.x) * fraction,
    y: p.y + (cy - p.y) * fraction,
  });
  return { tl: pull(q.tl), tr: pull(q.tr), br: pull(q.br), bl: pull(q.bl) };
};

/**
 * Aspect ratio (long side / short side) of the physical document implied by
 * a quad on a photo of pixel size w×h. Uses the mean of opposite edge
 * lengths in pixel space.
 */
export const quadAspect = (q: Quad, imageW: number, imageH: number): number => {
  const px = (p: QuadPoint) => ({ x: p.x * imageW, y: p.y * imageH });
  const tl = px(q.tl);
  const tr = px(q.tr);
  const br = px(q.br);
  const bl = px(q.bl);
  const width = (dist(tl, tr) + dist(bl, br)) / 2;
  const height = (dist(tl, bl) + dist(tr, br)) / 2;
  if (width <= 0 || height <= 0) return 0;
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  return long / short;
};

/** Known document long/short aspect ratios. */
const DOC_ASPECTS: { size: Exclude<DocSize, 'auto'>; ratio: number }[] = [
  { size: 'letter', ratio: 279.4 / 215.9 }, // 1.294
  { size: 'a4', ratio: Math.SQRT2 }, //        1.414
  { size: 'id', ratio: 85.6 / 54 }, //         1.585
  // US/international business card, 3.5 × 2 in (Phase 23 §5). EU 85×55
  // cards (1.545) already fall in the ID band and build at ID-1 size, a few
  // mm off. Indian 90×55 (1.636) sits between the bands and stays 'auto'
  // (built at its own detected aspect) — widening tolerances to catch it
  // would start misreading real ID cards.
  { size: 'card', ratio: 88.9 / 50.8 }, //     1.750
];

/** Tolerance for classifying an aspect ratio as a known document size. */
const ASPECT_TOLERANCE = 0.045;

/**
 * Classifies the detected quad's aspect ratio as A4 / Letter / ID card, or
 * 'auto' when it matches none. This powers the size chip in review and the
 * default `pageSize` job option.
 */
export const classifyDocSize = (q: Quad, imageW: number, imageH: number): DocSize => {
  const aspect = quadAspect(q, imageW, imageH);
  if (aspect <= 0) return 'auto';

  let best: DocSize = 'auto';
  let bestDelta = ASPECT_TOLERANCE;
  for (const { size, ratio } of DOC_ASPECTS) {
    const delta = Math.abs(aspect - ratio);
    if (delta < bestDelta) {
      best = size;
      bestDelta = delta;
    }
  }
  return best;
};

export const DOC_SIZE_LABELS: Record<DocSize, string> = {
  a4: 'A4',
  letter: 'Letter',
  id: 'ID card',
  card: 'Business card',
  auto: 'Auto',
};
