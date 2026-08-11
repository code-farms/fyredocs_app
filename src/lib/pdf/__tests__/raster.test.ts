/**
 * Pins the raster wrapper's pure math and error routing: the scale clamp is
 * what keeps Android under its bitmap ceiling, and 'locked' classification
 * is what routes password-protected PDFs to the unlock tool instead of a
 * dead fallback.
 */

import { BROWSE_MAX_EDGE, classifyPdfError, computeRenderScale } from '../raster';

describe('computeRenderScale', () => {
  it('fits the longest edge to maxEdge', () => {
    // US Letter at 72dpi: 612x792 → longest 792.
    expect(computeRenderScale(612, 792, 2048)).toBeCloseTo(2048 / 792, 6);
    expect(computeRenderScale(792, 612, 2048)).toBeCloseTo(2048 / 792, 6);
  });

  it('clamps to [0.5, 4]', () => {
    expect(computeRenderScale(100, 100, 2048)).toBe(4); // tiny page → capped up
    expect(computeRenderScale(10_000, 10_000, 2048)).toBe(0.5); // giant page → floored
  });

  it('degenerate dims fall back to scale 1', () => {
    expect(computeRenderScale(0, 0, 2048)).toBe(1);
    expect(computeRenderScale(612, 792, 0)).toBe(1);
  });

  it('browse cap stays under the Android bitmap ceiling', () => {
    // 4 * longest must stay < 4096 only when longest is small; the cap itself
    // guarantees rendered edges never exceed maxEdge for normal pages.
    const scale = computeRenderScale(612, 792, BROWSE_MAX_EDGE);
    expect(792 * scale).toBeLessThanOrEqual(BROWSE_MAX_EDGE + 1);
    expect(BROWSE_MAX_EDGE).toBeLessThan(4096);
  });
});

describe('classifyPdfError', () => {
  it("recognizes password/security/encrypt shapes as 'locked'", () => {
    expect(classifyPdfError('java.lang.SecurityException: password required')).toBe('locked');
    expect(classifyPdfError('Document is encrypted')).toBe('locked');
    expect(classifyPdfError('PDF is LOCKED')).toBe('locked');
  });

  it("recognizes the Android bitmap/OOM cliff as 'too-large' (Phase 19)", () => {
    expect(classifyPdfError('Canvas: trying to draw too large(134217728bytes) bitmap.')).toBe('too-large');
    expect(classifyPdfError('java.lang.OutOfMemoryError: Failed to allocate')).toBe('too-large');
    expect(classifyPdfError('mmap failed: Out of memory')).toBe('too-large');
  });

  it("everything else is 'failed' (fallback path)", () => {
    expect(classifyPdfError('Data is not a valid PDF')).toBe('failed');
    expect(classifyPdfError('File Not Found: file:///x.pdf')).toBe('failed');
    expect(classifyPdfError('')).toBe('failed');
  });
});
