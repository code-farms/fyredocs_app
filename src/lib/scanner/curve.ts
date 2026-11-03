/**
 * Curved-page crop geometry (Phase 23 §4 dewarp). PURE.
 *
 * A curved crop is the corner quad plus the MIDPOINT of each edge; each edge
 * is the quadratic Bézier through its two corners and its midpoint, and the
 * worker flattens the page with a Coons patch over those four curves
 * (organize-pdf/internal/imaging/dewarp.go — same Bézier convention).
 *
 * The crop editor stores the curve as BOWS: each midpoint's offset from the
 * straight edge's midpoint. Dragging a corner then carries the curve with
 * it, instead of leaving a midpoint stranded where the old edge was.
 */

import { type Quad, type QuadPoint } from './quad';

export interface EdgeMids {
  top: QuadPoint;
  right: QuadPoint;
  bottom: QuadPoint;
  left: QuadPoint;
}

export type EdgeKey = keyof EdgeMids;

/** Each edge with its two corners, in the worker's orientation. */
export const EDGES: readonly [EdgeKey, keyof Quad, keyof Quad][] = [
  ['top', 'tl', 'tr'],
  ['right', 'tr', 'br'],
  ['bottom', 'bl', 'br'],
  ['left', 'tl', 'bl'],
];

/** Below this bow (fraction of the edge length) an edge counts as straight —
 *  matches the worker's detection threshold (midMinBow). */
export const MIN_BOW = 0.03;

const mid = (a: QuadPoint, b: QuadPoint): QuadPoint => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export const straightMids = (q: Quad): EdgeMids => ({
  top: mid(q.tl, q.tr),
  right: mid(q.tr, q.br),
  bottom: mid(q.bl, q.br),
  left: mid(q.tl, q.bl),
});

const map = (f: (k: EdgeKey) => QuadPoint): EdgeMids => ({ top: f('top'), right: f('right'), bottom: f('bottom'), left: f('left') });

/** Midpoints → bows (offsets from the straight midpoints) for quad q. */
export const bowsFromMids = (q: Quad, m: EdgeMids): EdgeMids => {
  const s = straightMids(q);
  return map((k) => ({ x: m[k].x - s[k].x, y: m[k].y - s[k].y }));
};

/** Bows → midpoints for quad q, clamped to the image. */
export const midsFromBows = (q: Quad, bows: EdgeMids): EdgeMids => {
  const s = straightMids(q);
  const c = (v: number) => Math.min(1, Math.max(0, v));
  return map((k) => ({ x: c(s[k].x + bows[k].x), y: c(s[k].y + bows[k].y) }));
};

export const ZERO_BOWS: EdgeMids = map(() => ({ x: 0, y: 0 }));

/** Largest bow as a fraction of its edge length (0 = flat). Pixel aspect
 *  matters (normalized x and y differ in scale), so pass the image size. */
export const curvature = (q: Quad, m: EdgeMids, w = 1, h = 1): number => {
  const s = straightMids(q);
  let worst = 0;
  for (const [k, a, b] of EDGES) {
    const len = Math.hypot((q[b].x - q[a].x) * w, (q[b].y - q[a].y) * h);
    if (len <= 0) continue;
    worst = Math.max(worst, Math.hypot((m[k].x - s[k].x) * w, (m[k].y - s[k].y) * h) / len);
  }
  return worst;
};

/** Whether a curve is worth sending — flat crops use the planar warp. */
export const isCurved = (q: Quad, m: EdgeMids | null | undefined, w = 1, h = 1): m is EdgeMids =>
  !!m && curvature(q, m, w, h) >= MIN_BOW;

/** Mirror across the vertical axis, consistent with mirrorQuadH: x flips
 *  and the left/right edges swap roles. */
export const mirrorMidsH = (m: EdgeMids): EdgeMids => ({
  top: { x: 1 - m.top.x, y: m.top.y },
  bottom: { x: 1 - m.bottom.x, y: m.bottom.y },
  left: { x: 1 - m.right.x, y: m.right.y },
  right: { x: 1 - m.left.x, y: m.left.y },
});

/** Pull midpoints toward the quad's centroid, as insetQuad does for corners. */
export const insetMids = (q: Quad, m: EdgeMids, fraction: number): EdgeMids => {
  const cx = (q.tl.x + q.tr.x + q.br.x + q.bl.x) / 4;
  const cy = (q.tl.y + q.tr.y + q.br.y + q.bl.y) / 4;
  return map((k) => ({ x: m[k].x + (cx - m[k].x) * fraction, y: m[k].y + (cy - m[k].y) * fraction }));
};

/** Quadratic Bézier control point that makes the curve pass through `m` at
 *  t = ½ — the worker's convention (c = 2m − (a+b)/2). */
export const controlPoint = (a: QuadPoint, m: QuadPoint, b: QuadPoint): QuadPoint => ({
  x: 2 * m.x - (a.x + b.x) / 2,
  y: 2 * m.y - (a.y + b.y) / 2,
});

/** SVG path (screen coordinates) for a quad with curved edges, clockwise. */
export const curvedPath = (q: Quad, m: EdgeMids): string => {
  const f = (p: QuadPoint) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  const ct = controlPoint(q.tl, m.top, q.tr);
  const cr = controlPoint(q.tr, m.right, q.br);
  const cb = controlPoint(q.br, m.bottom, q.bl);
  const cl = controlPoint(q.bl, m.left, q.tl);
  return `M${f(q.tl)} Q${f(ct)} ${f(q.tr)} Q${f(cr)} ${f(q.br)} Q${f(cb)} ${f(q.bl)} Q${f(cl)} ${f(q.tl)} Z`;
};

/** Clamp every midpoint to 0..1 (server validation rejects anything else). */
export const clampMids = (m: EdgeMids): EdgeMids => {
  const c = (v: number) => Math.min(1, Math.max(0, v));
  return map((k) => ({ x: c(m[k].x), y: c(m[k].y) }));
};

/** The curve a page's crop should use:
 *  - edgeMids === null — the user chose a flat crop;
 *  - edgeMids set — the user's curve;
 *  - otherwise detection's suggestion, but only while the corners are still
 *    the detected ones (a suggestion is relative to the quad it came with)
 *    and the bow is real. */
export const pageMids = (p: {
  corners?: Quad;
  edgeMids?: EdgeMids | null;
  suggestedMids?: EdgeMids;
  curvature?: number;
}): EdgeMids | undefined => {
  if (p.edgeMids === null) return undefined;
  if (p.edgeMids) return p.edgeMids;
  if (!p.corners && p.suggestedMids && (p.curvature ?? 0) >= MIN_BOW) return p.suggestedMids;
  return undefined;
};
