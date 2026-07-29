/**
 * Maps detection results from camera-frame buffer space into upright
 * ("output-orientation") space so the overlay and capture seeding agree with
 * what the user sees.
 *
 * VisionCamera streams frames in the sensor's native orientation and reports
 * the delta as Frame.orientation ('up' | 'right' | 'left' | 'down'): the
 * pixel data is rotated by that amount relative to the desired output
 * orientation, so consumers must counter-rotate. Quads here are normalized
 * 0..1, which makes the counter-rotation a pure coordinate shuffle.
 *
 * NOTE: 'right' vs 'left' chirality is the classic source of overlay-offset
 * bugs and must be confirmed on device for both platforms. The convention
 * below follows the common Android case (sensor landscape, device portrait,
 * frame reported 'right', displayed by rotating the buffer 90° clockwise).
 */

import { Quad, QuadPoint } from './quad';

export type FrameOrientation = 'up' | 'right' | 'left' | 'down';

/** Counter-rotates one normalized buffer-space point into upright space. */
const orientPoint = (p: QuadPoint, orientation: FrameOrientation): QuadPoint => {
  'worklet';
  switch (orientation) {
    case 'right':
      // Buffer is +90° from upright → display rotates it 90° CW.
      return { x: 1 - p.y, y: p.x };
    case 'left':
      // Buffer is −90° from upright → display rotates it 90° CCW.
      return { x: p.y, y: 1 - p.x };
    case 'down':
      return { x: 1 - p.x, y: 1 - p.y };
    default:
      return { x: p.x, y: p.y };
  }
};

/**
 * Counter-rotates (and un-mirrors) a normalized buffer-space quad into
 * upright space. Corner *roles* are reassigned afterwards by re-ordering,
 * because a rotated TL is no longer top-left.
 */
export const orientQuadToUp = (
  quad: Quad,
  orientation: FrameOrientation,
  isMirrored: boolean
): Quad => {
  'worklet';
  let pts = [
    orientPoint(quad.tl, orientation),
    orientPoint(quad.tr, orientation),
    orientPoint(quad.br, orientation),
    orientPoint(quad.bl, orientation),
  ];
  if (isMirrored) {
    pts = pts.map((p) => ({ x: 1 - p.x, y: p.y }));
  }

  // Reassign corner roles via the sum/diff heuristic (same as detection).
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

/** Frame dimensions after counter-rotation (90° rotations swap w/h). */
export const orientedDims = (
  width: number,
  height: number,
  orientation: FrameOrientation
): { width: number; height: number } => {
  'worklet';
  if (orientation === 'right' || orientation === 'left') {
    return { width: height, height: width };
  }
  return { width, height };
};
