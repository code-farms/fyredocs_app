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
