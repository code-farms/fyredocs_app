/**
 * On-device document edge detection for the live camera preview.
 *
 * This is a line-for-line port of the backend's pure-Go detector so the quad
 * drawn over the viewfinder is the same quad the server would find after
 * upload — corners are normalized 0..1, ordered TL/TR/BR/BL, and confidence
 * shares the backend's semantics (0 = nothing usable, never a hard failure).
 *
 * NOTE: constants and pipeline stages must stay in sync with
 * fyredocs_backend/organize-pdf/internal/imaging/detect.go — if the backend
 * tuning changes, change it here too, or live preview and server refinement
 * will disagree about where the document is.
 *
 * Pipeline: (caller downscales) grayscale luma → Gaussian blur → Sobel
 * gradient → percentile threshold + dilation → ρ-θ Hough → best
 * horizontal/vertical pairs → intersect → validate → score.
 *
 * Every function carries the 'worklet' directive because the entry point runs
 * inside a VisionCamera frame-processor worklet; the directive is inert when
 * the same code runs on the JS thread (tests, capture-time detection).
 */

import { Quad, QuadPoint, clampQuad, fullImageQuad } from './quad';

// Tuning constants — mirror detect.go exactly (see NOTE above).
const GRADIENT_PERCENTILE = 0.85; // edge-map threshold percentile
const HOUGH_THETA_STEPS = 180; // 1° angular resolution
const HOUGH_RHO_BIN = 2.0; // px per ρ bin
const MIN_QUAD_AREA_RATIO = 0.2; // accepted document must cover ≥20% of frame
const CORNER_ANGLE_TOL_DEG = 50.0; // rectangularity scoring span around 90°
const LINE_SEPARATION_RATIO = 0.25; // opposite sides must differ in ρ by ≥25% of dim
const SIDE_BUCKET_TOL_DEG = 35.0; // near-horizontal / near-vertical bucketing

export interface LiveDetection {
  quad: Quad;
  confidence: number;
}

/** The graceful fallback shared with the backend: full image, confidence 0. */
const fallback = (): LiveDetection => {
  'worklet';
  return { quad: fullImageQuad(), confidence: 0 };
};

/**
 * Subsamples a strided luma plane (camera YUV Y-plane) down to targetW wide.
 * Nearest-neighbor is enough: the Gaussian blur that follows swallows the
 * aliasing, and anything smarter would cost more than the detector itself.
 */
export const subsampleLuma = (
  src: Uint8Array,
  srcW: number,
  srcH: number,
  rowStride: number,
  pixelStride: number,
  targetW: number
): { luma: Uint8Array; width: number; height: number } => {
  'worklet';
  const scale = srcW / targetW;
  const width = targetW;
  const height = Math.max(1, Math.round(srcH / scale));
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const sy = Math.min(srcH - 1, Math.floor(y * scale));
    const rowBase = sy * rowStride;
    for (let x = 0; x < width; x += 1) {
      const sx = Math.min(srcW - 1, Math.floor(x * scale));
      out[y * width + x] = src[rowBase + sx * pixelStride];
    }
  }
  return { luma: out, width, height };
};

// ─── Blur ───────────────────────────────────────────────────────────────────

/**
 * 5-tap separable Gaussian, σ≈1.4 — same [2 4 5 4 2]/17 kernel as the
 * backend. Two passes with edge clamping.
 */
const gaussianBlur = (g: Uint8Array, w: number, h: number): Uint8Array => {
  'worklet';
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  // Horizontal pass.
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      let sum = 0;
      for (let k = -2; k <= 2; k += 1) {
        let sx = x + k;
        if (sx < 0) sx = 0;
        else if (sx > w - 1) sx = w - 1;
        // kernel [2,4,5,4,2] indexed by k+2
        sum += (k === 0 ? 5 : k === -1 || k === 1 ? 4 : 2) * g[row + sx];
      }
      tmp[row + x] = (sum / 17) | 0;
    }
  }
  // Vertical pass.
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let sum = 0;
      for (let k = -2; k <= 2; k += 1) {
        let sy = y + k;
        if (sy < 0) sy = 0;
        else if (sy > h - 1) sy = h - 1;
        sum += (k === 0 ? 5 : k === -1 || k === 1 ? 4 : 2) * tmp[sy * w + x];
      }
      out[y * w + x] = (sum / 17) | 0;
    }
  }
  return out;
};

// ─── Gradient ───────────────────────────────────────────────────────────────

/** 3×3 Sobel, L1 magnitude (|gx|+|gy| — cheaper than L2, same ordering). */
const sobelMagnitude = (g: Uint8Array, w: number, h: number): Int32Array => {
  'worklet';
  const mag = new Int32Array(w * h);
  const at = (x: number, y: number): number => {
    if (x < 0) x = 0;
    else if (x > w - 1) x = w - 1;
    if (y < 0) y = 0;
    else if (y > h - 1) y = h - 1;
    return g[y * w + x];
  };
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let gx =
        -at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1) +
        at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1);
      let gy =
        -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) +
        at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
      if (gx < 0) gx = -gx;
      if (gy < 0) gy = -gy;
      mag[y * w + x] = gx + gy;
    }
  }
  return mag;
};

/**
 * Binarizes the magnitude map at the given percentile via a 256-bin histogram
 * over the clamped magnitude range — identical binning to the backend so the
 * same pixels survive.
 */
const thresholdPercentile = (
  mag: Int32Array,
  w: number,
  h: number,
  percentile: number
): Uint8Array => {
  'worklet';
  let maxVal = 1;
  for (let i = 0; i < mag.length; i += 1) {
    if (mag[i] > maxVal) maxVal = mag[i];
  }
  const hist = new Int32Array(256);
  for (let i = 0; i < mag.length; i += 1) {
    hist[((mag[i] * 255) / maxVal) | 0] += 1;
  }
  const target = (w * h * percentile) | 0;
  let cum = 0;
  let threshBin = 255;
  for (let i = 0; i < 256; i += 1) {
    cum += hist[i];
    if (cum >= target) {
      threshBin = i;
      break;
    }
  }
  let thresh = ((threshBin * maxVal) / 255) | 0;
  if (thresh < 1) thresh = 1;

  const edges = new Uint8Array(w * h);
  for (let i = 0; i < mag.length; i += 1) {
    edges[i] = mag[i] >= thresh ? 1 : 0;
  }
  return edges;
};

/** One pass of 3×3 binary dilation (reads a copy, writes in place). */
const dilate3x3 = (edges: Uint8Array, w: number, h: number): void => {
  'worklet';
  const src = edges.slice();
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (src[y * w + x]) continue;
      let found = 0;
      for (let dy = -1; dy <= 1 && !found; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < w && ny >= 0 && ny < h && src[ny * w + nx]) {
            found = 1;
            break;
          }
        }
      }
      edges[y * w + x] = found;
    }
  }
};

// ─── Hough transform ────────────────────────────────────────────────────────

/**
 * One detected line in polar form. Polar (ρ, θ) rather than endpoints because
 * the accumulator votes in that space; θ ∈ [0, π) since a line and its 180°
 * rotation are the same line — side pairing below relies on that.
 */
interface HoughLine {
  rho: number;
  theta: number;
  votes: number;
}

/** ρ-θ Hough over the edge map; returns 3×3-NMS-filtered peaks, votes desc. */
const houghLines = (edges: Uint8Array, w: number, h: number): HoughLine[] => {
  'worklet';
  const diag = Math.hypot(w, h);
  const nRho = ((2 * diag) / HOUGH_RHO_BIN + 1) | 0;
  const nTheta = HOUGH_THETA_STEPS;

  const sinT = new Float32Array(nTheta);
  const cosT = new Float32Array(nTheta);
  for (let t = 0; t < nTheta; t += 1) {
    const angle = (t * Math.PI) / nTheta;
    sinT[t] = Math.sin(angle);
    cosT[t] = Math.cos(angle);
  }

  const acc = new Int32Array(nRho * nTheta);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (!edges[y * w + x]) continue;
      for (let t = 0; t < nTheta; t += 1) {
        const rho = x * cosT[t] + y * sinT[t];
        const rBin = ((rho + diag) / HOUGH_RHO_BIN) | 0;
        if (rBin >= 0 && rBin < nRho) {
          acc[rBin * nTheta + t] += 1;
        }
      }
    }
  }

  const minDim = h < w ? h : w;
  const minVotes = (minDim * 0.25) | 0;

  // Peak extraction with 3×3 neighborhood NMS in accumulator space. The
  // equal-vote tie-break (earlier cell wins) matches the backend so both
  // implementations pick the same peak from a plateau.
  const peaks: HoughLine[] = [];
  for (let r = 0; r < nRho; r += 1) {
    for (let t = 0; t < nTheta; t += 1) {
      const v = acc[r * nTheta + t];
      if (v < minVotes) continue;
      let isPeak = true;
      for (let dr = -1; dr <= 1 && isPeak; dr += 1) {
        for (let dt = -1; dt <= 1; dt += 1) {
          if (dr === 0 && dt === 0) continue;
          const nr = r + dr;
          const nt = (t + dt + nTheta) % nTheta;
          if (nr < 0 || nr >= nRho) continue;
          const nv = acc[nr * nTheta + nt];
          if (nv > v || (nv === v && (dr < 0 || (dr === 0 && dt < 0)))) {
            isPeak = false;
            break;
          }
        }
      }
      if (isPeak) {
        peaks.push({
          rho: r * HOUGH_RHO_BIN - diag,
          theta: (t * Math.PI) / nTheta,
          votes: v,
        });
      }
    }
  }

  peaks.sort((a, b) => b.votes - a.votes);
  return peaks;
};

/**
 * Buckets lines into near-horizontal / near-vertical and picks the two
 * strongest per bucket that are far enough apart in ρ to be opposite sides.
 */
const selectSidePairs = (
  lines: HoughLine[],
  w: number,
  h: number
): { hPair: [HoughLine, HoughLine]; vPair: [HoughLine, HoughLine] } | null => {
  'worklet';
  const tol = (SIDE_BUCKET_TOL_DEG * Math.PI) / 180;

  const horiz: HoughLine[] = [];
  const vert: HoughLine[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i];
    const dTo90 = Math.abs(l.theta - Math.PI / 2);
    if (dTo90 < tol) horiz.push(l);
    else if (l.theta < tol || l.theta > Math.PI - tol) vert.push(l);
  }

  const pick = (bucket: HoughLine[], minSep: number): [HoughLine, HoughLine] | null => {
    for (let i = 0; i < bucket.length; i += 1) {
      for (let j = i + 1; j < bucket.length; j += 1) {
        // θ-wraparound care: near-vertical lines can sit at θ≈0 and θ≈π with
        // opposite ρ signs while describing nearby lines.
        const ri = bucket[i].rho;
        let rj = bucket[j].rho;
        if (Math.abs(bucket[i].theta - bucket[j].theta) > Math.PI / 2) rj = -rj;
        if (Math.abs(ri - rj) >= minSep) return [bucket[i], bucket[j]];
      }
    }
    return null;
  };

  const hPair = pick(horiz, LINE_SEPARATION_RATIO * h);
  const vPair = pick(vert, LINE_SEPARATION_RATIO * w);
  if (!hPair || !vPair) return null;
  return { hPair, vPair };
};

/** Solves the 2×2 system for two ρ-θ lines; null when near-parallel. */
const intersect = (a: HoughLine, b: HoughLine): QuadPoint | null => {
  'worklet';
  const a1 = Math.cos(a.theta);
  const b1 = Math.sin(a.theta);
  const a2 = Math.cos(b.theta);
  const b2 = Math.sin(b.theta);
  const det = a1 * b2 - a2 * b1;
  if (Math.abs(det) < 1e-6) return null;
  return {
    x: (a.rho * b2 - b.rho * b1) / det,
    y: (a1 * b.rho - a2 * a.rho) / det,
  };
};

// ─── Quad assembly & validation ─────────────────────────────────────────────

/**
 * Assigns four arbitrary points to TL/TR/BR/BL via the classic sum/diff
 * heuristic: TL min(x+y), BR max(x+y), TR max(x−y), BL min(x−y).
 */
const orderCorners = (pts: QuadPoint[]): Quad => {
  'worklet';
  let tl = pts[0];
  let tr = pts[0];
  let br = pts[0];
  let bl = pts[0];
  let minSum = Infinity;
  let maxSum = -Infinity;
  let minDiff = Infinity;
  let maxDiff = -Infinity;
  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i];
    const sum = p.x + p.y;
    const diff = p.x - p.y;
    if (sum < minSum) {
      minSum = sum;
      tl = p;
    }
    if (sum > maxSum) {
      maxSum = sum;
      br = p;
    }
    if (diff > maxDiff) {
      maxDiff = diff;
      tr = p;
    }
    if (diff < minDiff) {
      minDiff = diff;
      bl = p;
    }
  }
  return { tl, tr, br, bl };
};

const quadCorners = (q: Quad): QuadPoint[] => {
  'worklet';
  return [q.tl, q.tr, q.br, q.bl];
};

/** Shoelace area (absolute, winding-independent) of a normalized quad. */
export const quadArea = (q: Quad): number => {
  'worklet';
  const pts = quadCorners(q);
  let sum = 0;
  for (let i = 0; i < 4; i += 1) {
    const j = (i + 1) % 4;
    sum += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(sum) / 2;
};

/** Convexity check: every cross product of consecutive edges shares a sign. */
const isConvex = (q: Quad): boolean => {
  'worklet';
  const pts = quadCorners(q);
  let sign = 0;
  for (let i = 0; i < 4; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const c = pts[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-12) return false; // collinear — degenerate
    const s = cross < 0 ? -1 : 1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
};

/** Interior corner angles in degrees, TL/TR/BR/BL order. */
const cornerAngles = (q: Quad): number[] => {
  'worklet';
  const pts = quadCorners(q);
  const angles = [0, 0, 0, 0];
  for (let i = 0; i < 4; i += 1) {
    const prev = pts[(i + 3) % 4];
    const cur = pts[i];
    const next = pts[(i + 1) % 4];
    const v1x = prev.x - cur.x;
    const v1y = prev.y - cur.y;
    const v2x = next.x - cur.x;
    const v2y = next.y - cur.y;
    const m1 = Math.hypot(v1x, v1y);
    const m2 = Math.hypot(v2x, v2y);
    if (m1 === 0 || m2 === 0) {
      angles[i] = 0;
      continue;
    }
    let cos = (v1x * v2x + v1y * v2y) / (m1 * m2);
    if (cos < -1) cos = -1;
    else if (cos > 1) cos = 1;
    angles[i] = (Math.acos(cos) * 180) / Math.PI;
  }
  return angles;
};

/**
 * Mirrors the backend's Quad.Validate: convex, corners near the unit square,
 * meaningful area, no pathological corner angles.
 */
const isValidQuad = (q: Quad): boolean => {
  'worklet';
  const pts = quadCorners(q);
  for (let i = 0; i < 4; i += 1) {
    const p = pts[i];
    if (p.x < -0.05 || p.x > 1.05 || p.y < -0.05 || p.y > 1.05) return false;
  }
  if (!isConvex(q)) return false;
  if (quadArea(q) < 0.05) return false;
  const angles = cornerAngles(q);
  for (let i = 0; i < 4; i += 1) {
    if (angles[i] < 30 || angles[i] > 150) return false;
  }
  return true;
};

/** 0..1 confidence: 0.5·votes + 0.25·area + 0.25·rectangularity. */
const scoreQuad = (
  quad: Quad,
  area: number,
  hPair: [HoughLine, HoughLine],
  vPair: [HoughLine, HoughLine],
  w: number,
  h: number
): number => {
  'worklet';
  const minDim = h < w ? h : w;

  // Vote strength: mean votes normalized against the shorter dimension (a
  // full-width edge line would collect ≈minDim votes).
  const totalVotes = hPair[0].votes + hPair[1].votes + vPair[0].votes + vPair[1].votes;
  let voteScore = totalVotes / 4 / minDim;
  if (voteScore > 1) voteScore = 1;

  // Area: ramp 0.2 → 0.6 maps to 0 → 1.
  let areaScore = (area - 0.2) / 0.4;
  if (areaScore < 0) areaScore = 0;
  else if (areaScore > 1) areaScore = 1;

  // Rectangularity: mean deviation of corner angles from 90°.
  const angles = cornerAngles(quad);
  let dev = 0;
  for (let i = 0; i < 4; i += 1) {
    dev += Math.abs(angles[i] - 90);
  }
  dev /= 4;
  let rectScore = 1 - dev / CORNER_ANGLE_TOL_DEG;
  if (rectScore < 0) rectScore = 0;

  let conf = 0.5 * voteScore + 0.25 * areaScore + 0.25 * rectScore;
  if (conf < 0) conf = 0;
  else if (conf > 1) conf = 1;
  return conf;
};

// ─── Entry point ────────────────────────────────────────────────────────────

/**
 * Locates the document quadrilateral in a grayscale luma buffer. Never fails
 * hard: any inconclusive stage returns the full-image quad with confidence 0,
 * exactly like the backend's DetectDocumentQuad.
 *
 * The caller is expected to hand in an already-small buffer (~240px wide via
 * subsampleLuma) — unlike the backend there is no internal downscale, because
 * on the hot path the camera frame is subsampled straight off the Y-plane.
 */
export const detectQuadInLuma = (luma: Uint8Array, w: number, h: number): LiveDetection => {
  'worklet';
  if (w < 32 || h < 32) return fallback();

  const blurred = gaussianBlur(luma, w, h);
  const mag = sobelMagnitude(blurred, w, h);
  const edges = thresholdPercentile(mag, w, h, GRADIENT_PERCENTILE);
  dilate3x3(edges, w, h);

  const lines = houghLines(edges, w, h);
  const pairs = selectSidePairs(lines, w, h);
  if (!pairs) return fallback();

  const pts: QuadPoint[] = [];
  for (let i = 0; i < 2; i += 1) {
    for (let j = 0; j < 2; j += 1) {
      const p = intersect(pairs.hPair[i], pairs.vPair[j]);
      if (!p) return fallback();
      pts.push(p);
    }
  }

  // Same order as the backend: order in pixel space, normalize, then clamp.
  const ordered = orderCorners(pts);
  const norm: Quad = clampQuad({
    tl: { x: ordered.tl.x / w, y: ordered.tl.y / h },
    tr: { x: ordered.tr.x / w, y: ordered.tr.y / h },
    br: { x: ordered.br.x / w, y: ordered.br.y / h },
    bl: { x: ordered.bl.x / w, y: ordered.bl.y / h },
  });

  if (!isValidQuad(norm)) return fallback();
  const area = quadArea(norm);
  if (area < MIN_QUAD_AREA_RATIO) return fallback();

  return { quad: norm, confidence: scoreQuad(norm, area, pairs.hPair, pairs.vPair, w, h) };
};
