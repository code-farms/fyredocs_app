/**
 * Viewer page themes (Phase 11) as Skia 4x5 color matrices — applied via the
 * declarative <ColorMatrix> filter, NOT the scanner's grade shader (which has
 * no invert uniform; this is the same Skia pipeline with a built-in filter,
 * still zero new shaders). Pure — the matrices are unit-tested numbers.
 *
 * Matrix layout (row-major, 4 rows × 5 cols): R' G' B' A' rows over
 * [R, G, B, A, offset] columns, channel values normalized 0..1.
 */

import type { Preferences } from './preferences';

export type ViewerTheme = Preferences['viewerTheme'];
/** A theme the render path can draw — 'auto' resolved away. */
export type ResolvedViewerTheme = Exclude<ViewerTheme, 'auto'>;

/**
 * Resolve the stored preference against the app color scheme (Phase 21):
 * 'auto' follows the scheme — night when dark, normal when light — so a dark
 * UI never frames a full-white page by default. Explicit choices pass
 * through untouched.
 */
export const resolveViewerTheme = (
  pref: ViewerTheme,
  scheme: 'light' | 'dark' | null | undefined,
): ResolvedViewerTheme => (pref === 'auto' ? (scheme === 'dark' ? 'night' : 'normal') : pref);

/** Identity — 'normal' renders pages untouched. */
export const IDENTITY_MATRIX: number[] = [
  1, 0, 0, 0, 0,
  0, 1, 0, 0, 0,
  0, 0, 1, 0, 0,
  0, 0, 0, 1, 0,
];

/** Night: full RGB inversion, slightly compressed toward dark gray so pure
 *  white paper becomes near-black (0.06) instead of harsh #000, and text
 *  stays readable. Alpha untouched. */
export const NIGHT_MATRIX: number[] = [
  -0.94, 0, 0, 0, 1,
  0, -0.94, 0, 0, 1,
  0, 0, -0.94, 0, 1,
  0, 0, 0, 1, 0,
];

/** Sepia: the standard luminance-weighted warm ramp. */
export const SEPIA_MATRIX: number[] = [
  0.393, 0.769, 0.189, 0, 0,
  0.349, 0.686, 0.168, 0, 0,
  0.272, 0.534, 0.131, 0, 0,
  0, 0, 0, 1, 0,
];

/** Matrix for a theme; null means "no filter" so 'normal' skips the filter
 *  node entirely instead of multiplying by identity per frame. */
export const themeMatrix = (theme: ResolvedViewerTheme): number[] | null => {
  switch (theme) {
    case 'night':
      return NIGHT_MATRIX;
    case 'sepia':
      return SEPIA_MATRIX;
    default:
      return null;
  }
};

/** Backdrop color BEHIND pages per theme — must not flash white in night
 *  mode. Values are theme-independent content (viewer surface), consumed via
 *  the HUD-style constant object below rather than scheme tokens. */
export const themeBackdrop = (theme: ResolvedViewerTheme): 'dark' | 'sepia' | 'default' => {
  switch (theme) {
    case 'night':
      return 'dark';
    case 'sepia':
      return 'sepia';
    default:
      return 'default';
  }
};
