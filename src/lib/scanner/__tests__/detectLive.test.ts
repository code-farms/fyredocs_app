/// <reference types="jest" />
/**
 * Parity tests for the on-device detector. These port the backend's fixtures
 * (fyredocs_backend/organize-pdf/internal/imaging/detect_test.go) so the TS
 * port and the Go implementation are held to the same expectations: a clean
 * synthetic document is found within ±0.03 per corner, and degenerate inputs
 * fall back to the full-image quad with confidence 0 instead of failing.
 */

import { detectQuadInLuma, subsampleLuma } from '../detectLive';
import { Quad, fullImageQuad, isFullImageQuad } from '../quad';

/**
 * Draws a bright quad on a dark luma canvas via crossing-number
 * point-in-polygon — the luma twin of the backend's syntheticDocument.
 */
const syntheticDocument = (w: number, h: number, quad: Quad): Uint8Array => {
  const luma = new Uint8Array(w * h).fill(31); // dark background ≈ RGB(30,30,35)
  const poly = [
    { x: quad.tl.x * w, y: quad.tl.y * h },
    { x: quad.tr.x * w, y: quad.tr.y * h },
    { x: quad.br.x * w, y: quad.br.y * h },
    { x: quad.bl.x * w, y: quad.bl.y * h },
  ];
  const inside = (x: number, y: number): boolean => {
    let crossings = 0;
    for (let i = 0; i < 4; i += 1) {
      const a = poly[i];
      const b = poly[(i + 1) % 4];
      if (a.y > y !== b.y > y) {
        const xInt = a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x);
        if (x < xInt) crossings += 1;
      }
    }
    return crossings % 2 === 1;
  };
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (inside(x + 0.5, y + 0.5)) luma[y * w + x] = 234; // bright paper
    }
  }
  return luma;
};

// Mulberry32 — deterministic noise without pulling in a dependency.
const makeRng = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe('detectQuadInLuma', () => {
  it('finds a clean synthetic document within ±0.03 per corner', () => {
    const want: Quad = {
      tl: { x: 0.15, y: 0.12 },
      tr: { x: 0.88, y: 0.1 },
      br: { x: 0.9, y: 0.88 },
      bl: { x: 0.12, y: 0.9 },
    };
    const luma = syntheticDocument(400, 500, want);

    const { quad, confidence } = detectQuadInLuma(luma, 400, 500);
    expect(confidence).toBeGreaterThanOrEqual(0.5);

    (['tl', 'tr', 'br', 'bl'] as const).forEach((corner) => {
      expect(Math.abs(quad[corner].x - want[corner].x)).toBeLessThanOrEqual(0.03);
      expect(Math.abs(quad[corner].y - want[corner].y)).toBeLessThanOrEqual(0.03);
    });
  });

  it('still finds the document at live-preview resolution (~240px)', () => {
    const want: Quad = {
      tl: { x: 0.15, y: 0.12 },
      tr: { x: 0.88, y: 0.1 },
      br: { x: 0.9, y: 0.88 },
      bl: { x: 0.12, y: 0.9 },
    };
    // Full-res capture subsampled the same way the frame processor does.
    const full = syntheticDocument(1200, 1600, want);
    const { luma, width, height } = subsampleLuma(full, 1200, 1600, 1200, 1, 240);
    expect(width).toBe(240);
    expect(height).toBe(320);

    const { quad, confidence } = detectQuadInLuma(luma, width, height);
    expect(confidence).toBeGreaterThanOrEqual(0.5);
    (['tl', 'tr', 'br', 'bl'] as const).forEach((corner) => {
      expect(Math.abs(quad[corner].x - want[corner].x)).toBeLessThanOrEqual(0.04);
      expect(Math.abs(quad[corner].y - want[corner].y)).toBeLessThanOrEqual(0.04);
    });
  });

  it('returns the full-image fallback with confidence 0 on a blank image', () => {
    const luma = new Uint8Array(300 * 400).fill(128);
    const { quad, confidence } = detectQuadInLuma(luma, 300, 400);
    expect(confidence).toBe(0);
    expect(isFullImageQuad(quad)).toBe(true);
  });

  it('never claims high confidence on pure noise', () => {
    const rng = makeRng(42);
    const luma = new Uint8Array(300 * 400);
    for (let i = 0; i < luma.length; i += 1) luma[i] = (rng() * 256) | 0;
    const { confidence } = detectQuadInLuma(luma, 300, 400);
    expect(confidence).toBeLessThanOrEqual(0.7);
  });

  it('returns the full-image fallback for a tiny image', () => {
    const luma = new Uint8Array(8 * 8);
    const { quad, confidence } = detectQuadInLuma(luma, 8, 8);
    expect(confidence).toBe(0);
    expect(quad).toEqual(fullImageQuad());
  });
});
