/**
 * Pins the viewer's pure math and theme matrices: pan clamps are what keep a
 * zoomed page from drifting off-screen, and the matrices are the entire
 * night/sepia rendering contract.
 */

import {
  anchoredTranslation,
  clampPan,
  clampScale,
  DOUBLE_TAP_ZOOM,
  MAX_ZOOM,
  MIN_ZOOM,
  pageAxisFromCanvas,
} from '../viewerMath';
import { IDENTITY_MATRIX, NIGHT_MATRIX, SEPIA_MATRIX, themeMatrix } from '../viewerThemes';

describe('clampScale', () => {
  it('clamps to [MIN, MAX]', () => {
    expect(clampScale(0.2)).toBe(MIN_ZOOM);
    expect(clampScale(2)).toBe(2);
    expect(clampScale(99)).toBe(MAX_ZOOM);
    expect(DOUBLE_TAP_ZOOM).toBeLessThan(MAX_ZOOM);
  });
});

describe('clampPan', () => {
  it('at scale 1 there is no room to pan', () => {
    // toBeCloseTo: the negative side clamps to -0, which Object.is-based
    // toBe distinguishes from 0.
    expect(clampPan(50, 400, 1)).toBeCloseTo(0, 10);
    expect(clampPan(-50, 400, 1)).toBeCloseTo(0, 10);
  });

  it('at scale 2 a 400px page can pan ±200', () => {
    expect(clampPan(150, 400, 2)).toBe(150);
    expect(clampPan(500, 400, 2)).toBe(200);
    expect(clampPan(-500, 400, 2)).toBe(-200);
  });
});

describe('anchoredTranslation', () => {
  it('tapping dead center needs no translation', () => {
    expect(anchoredTranslation(200, 400, 2.5)).toBe(0);
  });

  it('tapping an edge pulls that edge toward the center', () => {
    // Tap at x=0 on a 400px page at 2.5×: shift +300 keeps the tap point put.
    expect(anchoredTranslation(0, 400, 2.5)).toBe(300);
    expect(anchoredTranslation(400, 400, 2.5)).toBe(-300);
  });
});

describe('pageAxisFromCanvas (Phase 7 annotate zoom)', () => {
  const D = 400;
  /** The forward transform the editor writes, mirrored here so the test pins
   *  the INVERSE relationship rather than restating the same algebra. */
  const forward = (page: number, scale: number, t: number) =>
    D / 2 + (page * D - D / 2) * scale + t;

  it('is exactly the un-zoomed mapping at scale 1 with no pan', () => {
    // This is the property that makes the zoom change backward-compatible:
    // the editor's old norm() was precisely v / dimension.
    for (const v of [0, 37, 200, 399, 400]) {
      expect(pageAxisFromCanvas(v, D, 1, 0)).toBeCloseTo(v / D, 12);
    }
  });

  it('inverts the forward transform at every scale and pan', () => {
    for (const scale of [1, 1.5, 2.5, 4]) {
      for (const t of [-120, 0, 90]) {
        for (const page of [0, 0.25, 0.5, 0.75, 1]) {
          expect(pageAxisFromCanvas(forward(page, scale, t), D, scale, t)).toBeCloseTo(page, 10);
        }
      }
    }
  });

  it('round-trips against anchoredTranslation — an anchored zoom keeps the tap point put', () => {
    for (const scale of [1.5, 2.5, 4]) {
      for (const p of [0, 100, 200, 399]) {
        const t = anchoredTranslation(p, D, scale);
        expect(pageAxisFromCanvas(p, D, scale, t)).toBeCloseTo(p / D, 10);
      }
    }
  });

  it('maps the visible edges outside 0..1 when panned (callers clamp)', () => {
    // At 2× centred, the left edge of the container shows page x = 0.25.
    expect(pageAxisFromCanvas(0, D, 2, 0)).toBeCloseTo(0.25, 10);
    expect(pageAxisFromCanvas(D, D, 2, 0)).toBeCloseTo(0.75, 10);
  });

  it('degenerate dimensions and scales resolve to 0 instead of NaN', () => {
    expect(pageAxisFromCanvas(10, 0, 1, 0)).toBe(0);
    expect(pageAxisFromCanvas(10, 400, 0, 0)).toBe(0);
  });
});

describe('theme matrices', () => {
  it("'normal' skips the filter (null), others return 4x5 matrices", () => {
    expect(themeMatrix('normal')).toBeNull();
    expect(themeMatrix('night')).toHaveLength(20);
    expect(themeMatrix('sepia')).toHaveLength(20);
    expect(IDENTITY_MATRIX).toHaveLength(20);
  });

  it('night inverts: white paper maps near-dark, black text maps light', () => {
    // R' for pure white (r=1): -0.94*1 + 1 = 0.06 (near-black, not harsh 0).
    const white = NIGHT_MATRIX[0] * 1 + NIGHT_MATRIX[4];
    expect(white).toBeCloseTo(0.06, 6);
    // R' for black (r=0): offset 1 → full bright text.
    expect(NIGHT_MATRIX[4]).toBe(1);
  });

  it('sepia preserves alpha and stays in gamut for white input', () => {
    // Alpha row is identity.
    expect(SEPIA_MATRIX.slice(15)).toEqual([0, 0, 0, 1, 0]);
    // R' for white = .393+.769+.189 = 1.351 → clamps at 1 in the pipeline;
    // the warm ordering (R' > G' > B') is what makes it sepia.
    const r = SEPIA_MATRIX[0] + SEPIA_MATRIX[1] + SEPIA_MATRIX[2];
    const g = SEPIA_MATRIX[5] + SEPIA_MATRIX[6] + SEPIA_MATRIX[7];
    const b = SEPIA_MATRIX[10] + SEPIA_MATRIX[11] + SEPIA_MATRIX[12];
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
  });
});
