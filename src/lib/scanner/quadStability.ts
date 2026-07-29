/**
 * Edge-stability signal for auto capture: the quad the detector sees must
 * hold still (and stay confident) for a sustained window before the shutter
 * fires. This replaces "the phone is steady" as the primary gate — a steady
 * phone pointed at a blank wall must never auto-snap.
 *
 * Stability is measured as mean normalized corner displacement between
 * consecutive detections rather than polygon IOU: for near-identical quads
 * the two are monotonically related, and drift is a few subtractions per
 * corner instead of a polygon clipping pass.
 */

import { LiveDetection } from './detectLive';
import { Quad } from './quad';

/** Mean corner displacement between two normalized quads (0 = identical). */
export const quadDrift = (a: Quad, b: Quad): number => {
  const d = (p: { x: number; y: number }, q: { x: number; y: number }) =>
    Math.hypot(q.x - p.x, q.y - p.y);
  return (d(a.tl, b.tl) + d(a.tr, b.tr) + d(a.br, b.br) + d(a.bl, b.bl)) / 4;
};

// Window tuning: at ~6 detections/sec, 8 samples ≈ 1.3s of sustained lock —
// deliberately close to the 1200ms accelerometer-steadiness window it
// replaces, so auto-snap keeps its familiar rhythm.
const WINDOW_SIZE = 8;
const MAX_DRIFT = 0.02; // per-step mean corner movement (2% of frame)
const MIN_CONFIDENCE = 0.5; // every sample in the window must clear this
const MAX_SAMPLE_GAP_MS = 700; // a detection stall breaks the streak

/**
 * Sliding window over live detections. `push` returns whether the window
 * currently proves a stable, confidently-detected document.
 */
export class QuadStabilityTracker {
  private samples: { quad: Quad; confidence: number; at: number }[] = [];

  /** Feeds one detection; timestamps are ms (Date.now()). */
  push(detection: LiveDetection, at: number): boolean {
    const last = this.samples[this.samples.length - 1];
    // A low-confidence frame or a stall means the document was lost — the
    // streak restarts rather than bridging the gap with stale corners.
    if (detection.confidence < MIN_CONFIDENCE || (last && at - last.at > MAX_SAMPLE_GAP_MS)) {
      this.samples = detection.confidence >= MIN_CONFIDENCE
        ? [{ quad: detection.quad, confidence: detection.confidence, at }]
        : [];
      return false;
    }
    this.samples.push({ quad: detection.quad, confidence: detection.confidence, at });
    if (this.samples.length > WINDOW_SIZE) this.samples.shift();
    return this.isStable();
  }

  /** True when a full window of confident detections barely moved. */
  isStable(): boolean {
    if (this.samples.length < WINDOW_SIZE) return false;
    for (let i = 1; i < this.samples.length; i += 1) {
      if (quadDrift(this.samples[i - 1].quad, this.samples[i].quad) > MAX_DRIFT) return false;
    }
    return true;
  }

  reset(): void {
    this.samples = [];
  }
}
