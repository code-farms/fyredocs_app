/**
 * Pins the two decisions that make signature import either work or produce a
 * blank/garbage signature: where the ink/paper split sits, and how tightly
 * the result crops. Both are pure; the Skia draw pass around them is glue.
 */

import {
  inkBounds,
  luminanceHistogram,
  pickInkThreshold,
  scaleBounds,
} from '../signatureImage';

/** Builds an RGBA byte array from a grey-level grid (0 = black, 255 = white). */
const rgba = (grid: number[][]): Uint8Array => {
  const h = grid.length;
  const w = grid[0].length;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      out[i] = grid[y][x];
      out[i + 1] = grid[y][x];
      out[i + 2] = grid[y][x];
      out[i + 3] = 255;
    }
  }
  return out;
};

const histOf = (bins: Record<number, number>): Uint32Array => {
  const h = new Uint32Array(256);
  for (const [k, v] of Object.entries(bins)) h[Number(k)] = v;
  return h;
};
const total = (h: Uint32Array) => h.reduce((a, b) => a + b, 0);

describe('pickInkThreshold', () => {
  it('splits a bimodal ink/paper histogram between the two peaks', () => {
    // 2% dark ink at 30, 98% paper at 230 — a typical photographed signature.
    const h = histOf({ 30: 200, 230: 9800 });
    const t = pickInkThreshold(h, total(h));
    expect(t).not.toBeNull();
    expect(t!).toBeGreaterThan(30);
    expect(t!).toBeLessThan(230);
  });

  it('adapts to exposure — a dim photo splits lower than a bright one', () => {
    const bright = histOf({ 60: 200, 250: 9800 });
    const dim = histOf({ 20: 200, 150: 9800 });
    const tb = pickInkThreshold(bright, total(bright))!;
    const td = pickInkThreshold(dim, total(dim))!;
    expect(td).toBeLessThan(tb);
  });

  it('refuses a blank page rather than "extracting" nothing', () => {
    const blank = histOf({ 250: 10000 });
    expect(pickInkThreshold(blank, total(blank))).toBeNull();
  });

  it('refuses an all-dark frame', () => {
    const dark = histOf({ 10: 10000 });
    expect(pickInkThreshold(dark, total(dark))).toBeNull();
  });

  it('refuses when "ink" would be most of the image (a photo of a wall)', () => {
    const mostly = histOf({ 40: 7000, 220: 3000 });
    expect(pickInkThreshold(mostly, total(mostly))).toBeNull();
  });

  it('refuses a speck too small to be a signature', () => {
    const speck = histOf({ 10: 2, 240: 100000 });
    expect(pickInkThreshold(speck, total(speck))).toBeNull();
  });

  it('guards degenerate input', () => {
    expect(pickInkThreshold(new Uint32Array(256), 0)).toBeNull();
    expect(pickInkThreshold(new Uint32Array(10), 100)).toBeNull();
  });
});

describe('luminanceHistogram', () => {
  it('bins by Rec.709 luma and counts every pixel once', () => {
    const { histogram, count } = luminanceHistogram(rgba([[0, 255]]));
    expect(count).toBe(2);
    expect(histogram[0]).toBe(1);
    expect(histogram[255]).toBe(1);
  });

  it('reads float pixel buffers too (Skia returns either)', () => {
    const floats = new Float32Array([0, 0, 0, 1, 1, 1, 1, 1]);
    const { histogram, count } = luminanceHistogram(floats, true);
    expect(count).toBe(2);
    expect(histogram[0]).toBe(1);
    expect(histogram[255]).toBe(1);
  });
});

describe('inkBounds', () => {
  const W = 255;
  const K = 0;

  it('finds the tightest box around the dark pixels', () => {
    const grid = [
      [W, W, W, W],
      [W, K, K, W],
      [W, K, W, W],
      [W, W, W, W],
    ];
    expect(inkBounds(rgba(grid), 4, 4, 128)).toEqual({ x: 1, y: 1, w: 2, h: 2 });
  });

  it('pads without escaping the image', () => {
    const grid = [
      [K, W],
      [W, W],
    ];
    // Padding would run off the top-left; it clamps instead.
    expect(inkBounds(rgba(grid), 2, 2, 128, 5)).toEqual({ x: 0, y: 0, w: 2, h: 2 });
  });

  it('returns null for a blank image instead of a zero-size crop', () => {
    const grid = [
      [W, W],
      [W, W],
    ];
    expect(inkBounds(rgba(grid), 2, 2, 128)).toBeNull();
  });

  it('treats the threshold as inclusive', () => {
    const grid = [[128, W]];
    expect(inkBounds(rgba(grid), 2, 1, 128)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
});

describe('scaleBounds', () => {
  it('expands a probe-space box onto the full image, never inward', () => {
    const out = scaleBounds({ x: 10, y: 5, w: 30, h: 12 }, 4);
    expect(out.x).toBeLessThanOrEqual(40);
    expect(out.y).toBeLessThanOrEqual(20);
    expect(out.w).toBeGreaterThanOrEqual(120);
    expect(out.h).toBeGreaterThanOrEqual(48);
  });
});
