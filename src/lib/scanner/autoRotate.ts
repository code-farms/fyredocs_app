/**
 * Aspect-based auto rotation (tier 1).
 *
 * A4 and Letter documents are portrait-native: when the detected quad for one
 * of them is wider than it is tall, the document was photographed sideways
 * and the page benefits from a 90° rotation. The backend applies
 * `pages[].rotation` after the perspective warp, so suggesting a rotation is
 * all the client needs to do.
 *
 * Direction is undecidable without reading text — a sideways page could need
 * 90° or 270°, and an upside-down one 180°. Tier 1 always suggests 90°; the
 * user can override in crop, exactly as before. Non-standard aspects
 * (receipts, ID cards — landscape-native) are never rotated.
 */

import { Quad, classifyDocSize, quadAspect } from './quad';

/** Suggested rotation for a freshly detected page: 0 or 90. */
export const suggestAutoRotation = (quad: Quad, imageW: number, imageH: number): 0 | 90 => {
  if (imageW <= 0 || imageH <= 0) return 0;
  const size = classifyDocSize(quad, imageW, imageH);
  if (size !== 'a4' && size !== 'letter') return 0;

  // classifyDocSize matched on long/short ratio; orientation comes from the
  // raw edge lengths: wider than tall = landscape framing of a portrait doc.
  const px = (p: { x: number; y: number }) => ({ x: p.x * imageW, y: p.y * imageH });
  const tl = px(quad.tl);
  const tr = px(quad.tr);
  const br = px(quad.br);
  const bl = px(quad.bl);
  const d = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot(b.x - a.x, b.y - a.y);
  const width = (d(tl, tr) + d(bl, br)) / 2;
  const height = (d(tl, bl) + d(tr, br)) / 2;
  return width > height ? 90 : 0;
};

// Re-exported so callers pairing rotation with size classification don't need
// two imports for one detection result.
export { classifyDocSize, quadAspect };
