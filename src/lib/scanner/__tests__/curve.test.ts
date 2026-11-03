/// <reference types="jest" />
import {
  bowsFromMids,
  clampMids,
  controlPoint,
  curvature,
  curvedPath,
  insetMids,
  isCurved,
  midsFromBows,
  mirrorMidsH,
  pageMids,
  straightMids,
  ZERO_BOWS,
} from '../curve';
import { insetQuad, mirrorQuadH, type Quad } from '../quad';

const q: Quad = { tl: { x: 0.1, y: 0.1 }, tr: { x: 0.9, y: 0.1 }, br: { x: 0.9, y: 0.9 }, bl: { x: 0.1, y: 0.9 } };

describe('curve geometry', () => {
  it('straight midpoints are flat', () => {
    expect(straightMids(q).top).toEqual({ x: 0.5, y: 0.1 });
    expect(curvature(q, straightMids(q))).toBe(0);
    expect(isCurved(q, straightMids(q))).toBe(false);
    expect(isCurved(q, null)).toBe(false);
  });

  it('bows survive a corner drag (the curve moves with its edge)', () => {
    const m = { ...straightMids(q), top: { x: 0.5, y: 0.18 } };
    const bows = bowsFromMids(q, m);
    const moved: Quad = { ...q, tl: { x: 0.2, y: 0.2 }, tr: { x: 0.8, y: 0.2 } };
    const next = midsFromBows(moved, bows);
    expect(next.top.y).toBeCloseTo(0.28);
    expect(next.top.x).toBeCloseTo(0.5);
    expect(midsFromBows(q, ZERO_BOWS)).toEqual(straightMids(q));
  });

  it('measures curvature against the edge length, aspect-aware', () => {
    const m = { ...straightMids(q), top: { x: 0.5, y: 0.14 } }; // bow 0.04 over a 0.8 edge
    expect(curvature(q, m)).toBeCloseTo(0.05);
    expect(isCurved(q, m)).toBe(true);
    // On a 3:4 photo the same normalized bow is shorter in pixels relative to the width.
    expect(curvature(q, m, 3000, 4000)).toBeCloseTo((0.04 * 4000) / (0.8 * 3000));
  });

  it('mirrors consistently with mirrorQuadH', () => {
    const m = { ...straightMids(q), left: { x: 0.05, y: 0.5 }, top: { x: 0.4, y: 0.15 } };
    const mm = mirrorMidsH(m);
    expect(mm.right).toEqual({ x: 0.95, y: 0.5 });
    expect(mm.top.x).toBeCloseTo(0.6);
    // A mirrored crop keeps its bow size.
    expect(curvature(mirrorQuadH(q), mm)).toBeCloseTo(curvature(q, m));
  });

  it('insets like insetQuad', () => {
    const inset = insetMids(q, straightMids(q), 0.02);
    expect(inset).toEqual(straightMids(insetQuad(q, 0.02)));
  });

  it('control point makes the Bézier pass through the midpoint', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 10, y: 0 };
    const c = controlPoint(a, { x: 5, y: 3 }, b);
    // B(½) = ¼a + ½c + ¼b
    expect(0.25 * a.y + 0.5 * c.y + 0.25 * b.y).toBeCloseTo(3);
  });

  it('builds a closed quadratic SVG path and clamps', () => {
    const path = curvedPath(q, straightMids(q));
    expect(path.startsWith('M0.1,0.1 Q')).toBe(true);
    expect(path.endsWith('Z')).toBe(true);
    expect((path.match(/Q/g) ?? []).length).toBe(4);
    expect(clampMids({ ...straightMids(q), top: { x: -1, y: 2 } }).top).toEqual({ x: 0, y: 1 });
  });
});

describe('pageMids', () => {
  const suggested = { ...straightMids(q), top: { x: 0.5, y: 0.2 } };

  it('follows detection while the corners are untouched and the bow is real', () => {
    expect(pageMids({ suggestedMids: suggested, curvature: 0.1 })).toBe(suggested);
    expect(pageMids({ suggestedMids: suggested, curvature: 0.01 })).toBeUndefined();
  });

  it('never applies a suggestion to user-moved corners', () => {
    expect(pageMids({ corners: q, suggestedMids: suggested, curvature: 0.1 })).toBeUndefined();
  });

  it('honours an explicit user curve or an explicit flat crop', () => {
    expect(pageMids({ corners: q, edgeMids: suggested })).toBe(suggested);
    expect(pageMids({ edgeMids: null, suggestedMids: suggested, curvature: 0.1 })).toBeUndefined();
  });
});
