import { useWindowDimensions } from 'react-native';

/**
 * Window-size breakpoints (Phase 18) — the ONE source of truth. Thresholds
 * follow the Material window-size classes; the tokens are documented in
 * DESIGN.md and pinned against it by breakpoint.test.ts (the tokenSync
 * pattern), so doc and code cannot drift.
 *
 * Breakpoints are SIZE-driven, never device-driven: an iPad Slide Over
 * window is phone-width and must get the compact layout, and a mid-session
 * Split View resize must re-derive live — which useWindowDimensions gives
 * for free and a device-type check never can. The test enforces that no
 * such check sneaks in anywhere under src/ (see DESIGN.md Breakpoints).
 */

export type Breakpoint = 'compact' | 'medium' | 'expanded';

/** Lower bounds (dp). Kept in sync with DESIGN.md by breakpoint.test.ts. */
export const BREAKPOINTS = {
  medium: 600,
  expanded: 840,
} as const;

/** Pure classifier — exported for tests and non-React callers. */
export const breakpointFor = (width: number): Breakpoint => {
  if (width >= BREAKPOINTS.expanded) return 'expanded';
  if (width >= BREAKPOINTS.medium) return 'medium';
  return 'compact';
};

export const useBreakpoint = (): Breakpoint => breakpointFor(useWindowDimensions().width);

/** Grid column counts per breakpoint — beside the classifier so layout
 *  numbers aren't scattered across screens. */
export const gridColumns = (bp: Breakpoint, kind: 'pages' | 'annotate'): number => {
  if (kind === 'pages') return bp === 'expanded' ? 6 : bp === 'medium' ? 4 : 3;
  return bp === 'expanded' ? 4 : bp === 'medium' ? 3 : 2;
};
