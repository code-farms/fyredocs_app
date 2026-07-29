/// <reference types="jest" />
/**
 * Unit tests for the scanner's pure logic modules: auto-capture stability
 * gating, aspect-based auto rotation, frame→upright coordinate mapping, and
 * filter uniform resolution.
 */

import { suggestAutoRotation } from '../autoRotate';
import { orientQuadToUp, orientedDims } from '../frameTransform';
import {
  defaultEnhancement,
  flattenGradeUniforms,
  isNeutralEnhancement,
  resolveGradeUniforms,
} from '../filters';
import { Quad, fullImageQuad, insetQuad } from '../quad';
import { QuadStabilityTracker, quadDrift } from '../quadStability';

/** A quad translated by (dx, dy) from a comfortable centered document. */
const quadAt = (dx: number, dy: number): Quad => ({
  tl: { x: 0.15 + dx, y: 0.12 + dy },
  tr: { x: 0.85 + dx, y: 0.12 + dy },
  br: { x: 0.85 + dx, y: 0.88 + dy },
  bl: { x: 0.15 + dx, y: 0.88 + dy },
});

describe('quadStability', () => {
  it('reports stable only after a full window of confident, still detections', () => {
    const tracker = new QuadStabilityTracker();
    let stable = false;
    for (let i = 0; i < 8; i += 1) {
      stable = tracker.push({ quad: quadAt(0.001 * i, 0), confidence: 0.8 }, i * 160);
    }
    expect(stable).toBe(true);
  });

  it('never stabilizes while panning', () => {
    const tracker = new QuadStabilityTracker();
    let stable = false;
    for (let i = 0; i < 12; i += 1) {
      // 5% frame drift per sample — a deliberate pan.
      stable = tracker.push({ quad: quadAt(0.05 * i, 0), confidence: 0.8 }, i * 160);
    }
    expect(stable).toBe(false);
  });

  it('restarts the streak on a low-confidence frame', () => {
    const tracker = new QuadStabilityTracker();
    for (let i = 0; i < 7; i += 1) {
      tracker.push({ quad: quadAt(0, 0), confidence: 0.8 }, i * 160);
    }
    // Document lost for one frame right before the window would fill.
    expect(tracker.push({ quad: fullImageQuad(), confidence: 0 }, 7 * 160)).toBe(false);
    expect(tracker.push({ quad: quadAt(0, 0), confidence: 0.8 }, 8 * 160)).toBe(false);
  });

  it('quadDrift is zero for identical quads and grows with movement', () => {
    expect(quadDrift(quadAt(0, 0), quadAt(0, 0))).toBe(0);
    expect(quadDrift(quadAt(0, 0), quadAt(0.1, 0))).toBeCloseTo(0.1, 5);
  });
});

describe('suggestAutoRotation', () => {
  it('suggests 90° for an A4 page photographed sideways', () => {
    // Landscape framing: quad wider than tall with A4's √2 ratio.
    const sideways: Quad = {
      tl: { x: 0.1, y: 0.2 },
      tr: { x: 0.9, y: 0.2 },
      br: { x: 0.9, y: 0.766 },
      bl: { x: 0.1, y: 0.766 },
    };
    // 1000×1000 image: width 800px, height 566px → aspect ≈ 1.414, landscape.
    expect(suggestAutoRotation(sideways, 1000, 1000)).toBe(90);
  });

  it('leaves an upright A4 page alone', () => {
    const upright: Quad = {
      tl: { x: 0.2, y: 0.1 },
      tr: { x: 0.766, y: 0.1 },
      br: { x: 0.766, y: 0.9 },
      bl: { x: 0.2, y: 0.9 },
    };
    expect(suggestAutoRotation(upright, 1000, 1000)).toBe(0);
  });

  it('never rotates non-standard aspects (receipts)', () => {
    const receipt: Quad = {
      tl: { x: 0.05, y: 0.4 },
      tr: { x: 0.95, y: 0.4 },
      br: { x: 0.95, y: 0.6 },
      bl: { x: 0.05, y: 0.6 },
    };
    expect(suggestAutoRotation(receipt, 1000, 1000)).toBe(0);
  });
});

describe('frameTransform', () => {
  const q: Quad = {
    tl: { x: 0.1, y: 0.2 },
    tr: { x: 0.9, y: 0.2 },
    br: { x: 0.9, y: 0.8 },
    bl: { x: 0.1, y: 0.8 },
  };

  it("is the identity for 'up'", () => {
    expect(orientQuadToUp(q, 'up', false)).toEqual(q);
    expect(orientedDims(640, 480, 'up')).toEqual({ width: 640, height: 480 });
  });

  it('swaps dimensions for 90° orientations', () => {
    expect(orientedDims(640, 480, 'right')).toEqual({ width: 480, height: 640 });
    expect(orientedDims(640, 480, 'left')).toEqual({ width: 480, height: 640 });
  });

  it('keeps corners normalized and role-consistent after rotation', () => {
    for (const orientation of ['right', 'left', 'down'] as const) {
      const out = orientQuadToUp(q, orientation, false);
      for (const corner of [out.tl, out.tr, out.br, out.bl]) {
        expect(corner.x).toBeGreaterThanOrEqual(0);
        expect(corner.x).toBeLessThanOrEqual(1);
        expect(corner.y).toBeGreaterThanOrEqual(0);
        expect(corner.y).toBeLessThanOrEqual(1);
      }
      // Corner roles must respect the sum/diff invariant after remapping.
      expect(out.tl.x + out.tl.y).toBeLessThanOrEqual(out.br.x + out.br.y);
      expect(out.tr.x - out.tr.y).toBeGreaterThanOrEqual(out.bl.x - out.bl.y);
    }
  });

  it('un-mirrors when the frame is mirrored', () => {
    const out = orientQuadToUp(q, 'up', true);
    expect(out.tl.x).toBeCloseTo(1 - q.tr.x, 10);
    expect(out.tr.x).toBeCloseTo(1 - q.tl.x, 10);
  });
});

describe('filters', () => {
  it('original with untouched sliders is neutral; any change is not', () => {
    const original = { ...defaultEnhancement(), filter: 'original' as const };
    expect(isNeutralEnhancement(original)).toBe(true);
    expect(isNeutralEnhancement({ ...original, brightness: 0.2 })).toBe(false);
    expect(isNeutralEnhancement({ ...original, shadowRemoval: true })).toBe(false);
    // borderCleanup is geometry-only — the pixels stay untouched.
    expect(isNeutralEnhancement({ ...original, borderCleanup: true })).toBe(true);
    expect(isNeutralEnhancement(defaultEnhancement())).toBe(false); // 'auto'
  });

  it('resolves original to identity uniforms', () => {
    const u = resolveGradeUniforms({ ...defaultEnhancement(), filter: 'original' }, undefined, 1);
    expect(u.gains).toEqual([1, 1, 1]);
    expect(u.black).toBe(0);
    expect(u.contrast).toBe(1);
    expect(u.brightness).toBe(0);
    expect(u.threshold).toBe(0);
    expect(u.grayscale).toBe(0);
  });

  it('auto uses the histogram params when available', () => {
    const auto = { gains: [1.2, 1.1, 1.3] as [number, number, number], black: 0.05 };
    const u = resolveGradeUniforms(defaultEnhancement(), auto, 1);
    expect(u.gains).toEqual(auto.gains);
    expect(u.black).toBe(auto.black);
  });

  it('flattens uniforms in declaration order with gains expanded', () => {
    const u = resolveGradeUniforms({ ...defaultEnhancement(), filter: 'original' }, undefined, 2);
    const flat = flattenGradeUniforms(u);
    // 15 uniforms, gains occupies 3 slots → 17 numbers.
    expect(flat).toHaveLength(17);
    expect(flat.slice(0, 3)).toEqual([1, 1, 1]);
    // gains fills slots 0-2, so sharpenStep (10th name) lands at index 11.
    expect(flat[11]).toBe(2);
  });

  it('toggles override preset strengths monotonically', () => {
    const base = { ...defaultEnhancement(), filter: 'photo' as const };
    const u1 = resolveGradeUniforms(base, undefined, 1);
    const u2 = resolveGradeUniforms({ ...base, shadowRemoval: true, backgroundClean: true }, undefined, 1);
    expect(u1.flatField).toBe(0);
    expect(u2.flatField).toBeGreaterThan(0.8);
    expect(u2.bgWhiten).toBeGreaterThan(0.7);
  });
});

describe('insetQuad', () => {
  it('pulls corners toward the centroid by the fraction', () => {
    const out = insetQuad(fullImageQuad(), 0.02);
    expect(out.tl.x).toBeCloseTo(0.01, 10);
    expect(out.tl.y).toBeCloseTo(0.01, 10);
    expect(out.br.x).toBeCloseTo(0.99, 10);
    expect(out.br.y).toBeCloseTo(0.99, 10);
  });
});
