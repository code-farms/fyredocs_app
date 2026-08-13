/**
 * Zoom/pan math for the viewer (Phase 11). PURE and worklet-safe — these run
 * inside gesture worklets, so no imports beyond numbers in/numbers out.
 */

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
/** Double-tap target: comfortable read zoom, well under MAX. */
export const DOUBLE_TAP_ZOOM = 2.5;

export const clampScale = (scale: number): number => {
  'worklet';
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
};

/**
 * Clamps a pan translation so the scaled page never shows a gap on a side it
 * could cover: at scale s, a page of size d rendered in a container of size d
 * overflows by d*(s-1), half on each side (transform origin is the center).
 */
export const clampPan = (translation: number, dimension: number, scale: number): number => {
  'worklet';
  const overflow = (dimension * (scale - 1)) / 2;
  return Math.min(overflow, Math.max(-overflow, translation));
};

/**
 * Translation that keeps the tapped point stationary while scaling from 1 to
 * `scale` around the center: the point at offset (p - center) moves to
 * (p - center) * scale, so shift by (center - p) * (scale - 1).
 */
export const anchoredTranslation = (
  tapPoint: number,
  dimension: number,
  scale: number
): number => {
  'worklet';
  return (dimension / 2 - tapPoint) * (scale - 1);
};

/**
 * Inverse of the center-origin zoom transform: a point in CONTAINER pixels →
 * the NORMALIZED 0..1 position on the content, along one axis.
 *
 * Forward (as written in the annotate editor, and as `clampPan` above assumes):
 *   `transform: [{ translateX }, { translateY }, { scale }]`
 * RN composes left-to-right, so the LAST entry applies to the content first:
 *   `v' = center + (v - center) * scale + translation`
 * Inverting that and dividing by the dimension gives the expression below.
 * Reorder the transform array and this inverse is wrong — keep them together.
 *
 * Two properties worth knowing (both pinned by tests): at scale 1 with no pan
 * it is exactly `v / dimension`, i.e. the un-zoomed mapping the editor used
 * before zoom existed; and it round-trips against `anchoredTranslation`, so a
 * double-tap-anchored zoom leaves the tapped point mapping to itself.
 */
export const pageAxisFromCanvas = (
  v: number,
  dimension: number,
  scale: number,
  translation: number
): number => {
  'worklet';
  if (dimension <= 0 || scale <= 0) return 0;
  return (v - translation - dimension / 2) / (scale * dimension) + 0.5;
};
