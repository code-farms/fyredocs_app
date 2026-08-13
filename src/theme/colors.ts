import { useColorScheme } from 'nativewind';

/**
 * Resolved color values for inline props (icon `color=`, ActivityIndicator,
 * SVG, LinearGradient) that can't consume NativeWind classes. Mirrors the
 * design tokens in global.css. RN's color parser wants comma-form hsl().
 *
 * THREE-WAY SYNC: every token lives in global.css + tailwind.config.js +
 * this file. src/theme/__tests__/tokenSync.test.ts parses global.css and
 * asserts this file matches — if you add or change a token, the test tells
 * you exactly what's out of sync.
 */

const hsl = (h: number, s: number, l: number) => `hsl(${h}, ${s}%, ${l}%)`;

/** Returns an alpha variant of an `hsl(h, s%, l%)` string as `hsla(...)`. */
export const withAlpha = (color: string, alpha: number): string => {
  const m = color.match(/hsl\(\s*([\d.]+),\s*([\d.]+)%,\s*([\d.]+)%\s*\)/);
  if (!m) return color;
  return `hsla(${m[1]}, ${m[2]}%, ${m[3]}%, ${alpha})`;
};

/**
 * Theme-independent colors for UI composited over live camera frames or
 * photo pixels (scanner HUD, quad overlays, corner handles). These are NOT
 * design tokens: they must stay legible over arbitrary imagery, not over the
 * app background, so they deliberately do not flip with the color scheme.
 * Use HUD.* in those surfaces — never inline hex literals.
 */
export const HUD = {
  white: '#ffffff',
  whiteMuted: 'rgba(255, 255, 255, 0.65)',
  scrim: 'rgba(0, 0, 0, 0.4)',
  /** Live-detection overlay: confident lock. */
  locked: '#22c55e',
  /** Live-detection overlay: still searching. */
  searching: '#facc15',
  /** Errors/destructive marks over imagery. */
  danger: '#f87171',
  /** QR modules: always black-on-white (pair with HUD.white) — scanners need
   *  fixed contrast polarity, so QR tiles never flip with the theme. */
  qrDark: '#000000',
  /** Viewer backdrop behind pages in night theme — tracks the page theme
   *  (a Skia color matrix), NOT the app scheme, so it lives here. */
  viewerNight: '#141414',
  /** Viewer backdrop for the sepia page theme. */
  viewerSepia: '#efe6d1',
  /** Page-edge hairline in night theme: inverted paper (~0.06 luminance) is
   *  nearly identical to the #141414 backdrop, so without this the page
   *  boundary vanishes (contrast pinned in viewer.test.ts). */
  viewerPageEdge: 'rgba(255,255,255,0.14)',
} as const;

export interface ThemeColors {
  background: string;
  foreground: string;
  card: string;
  cardForeground: string;
  popover: string;
  popoverForeground: string;
  border: string;
  input: string;
  ring: string;
  primary: string;
  primaryForeground: string;
  primaryHover: string;
  secondary: string;
  secondaryForeground: string;
  muted: string;
  mutedForeground: string;
  accent: string;
  accentForeground: string;
  success: string;
  successForeground: string;
  successSubtle: string;
  successSubtleForeground: string;
  warning: string;
  warningForeground: string;
  warningSubtle: string;
  warningSubtleForeground: string;
  destructive: string;
  destructiveForeground: string;
  destructiveSubtle: string;
  destructiveSubtleForeground: string;
  info: string;
  infoForeground: string;
  infoSubtle: string;
  infoSubtleForeground: string;
  /** Content color on the brand gradient — identical in both schemes. */
  onBrand: string;
  // brand ramp (static across schemes)
  brand50: string;
  brand100: string;
  brand200: string;
  brand300: string;
  brand400: string;
  brand500: string;
  brand600: string;
  brand700: string;
  brand800: string;
  brand900: string;
  brand950: string;
  // category accents
  category: Record<CategoryKey, string>;
  categorySubtle: Record<CategoryKey, string>;
}

export type CategoryKey =
  | 'organize'
  | 'optimize'
  | 'convert-to'
  | 'convert-from'
  | 'libreoffice'
  | 'edit'
  | 'security';

const BRAND = {
  onBrand: '#ffffff',
  brand50: hsl(302, 100, 98),
  brand100: hsl(301, 92, 95),
  brand200: hsl(301, 88, 90),
  brand300: hsl(301, 82, 81),
  brand400: hsl(301, 76, 64),
  brand500: hsl(302, 82, 50),
  brand600: hsl(302, 86, 41),
  brand700: hsl(303, 84, 33),
  brand800: hsl(304, 78, 26),
  brand900: hsl(305, 72, 20),
  brand950: hsl(306, 78, 12),
};

export const lightColors: ThemeColors = {
  background: hsl(255, 20, 98),
  foreground: hsl(256, 18, 10),
  card: hsl(0, 0, 100),
  cardForeground: hsl(256, 18, 10),
  popover: hsl(0, 0, 100),
  popoverForeground: hsl(256, 18, 10),
  border: hsl(254, 12, 90),
  input: hsl(254, 12, 88),
  ring: hsl(302, 86, 41),
  primary: hsl(302, 86, 41),
  primaryForeground: hsl(0, 0, 100),
  primaryHover: hsl(303, 84, 33),
  secondary: hsl(255, 16, 94),
  secondaryForeground: hsl(254, 11, 25),
  muted: hsl(255, 16, 95),
  mutedForeground: hsl(252, 7, 44),
  accent: hsl(301, 92, 96),
  accentForeground: hsl(303, 84, 30),
  success: hsl(152, 55, 34),
  successForeground: hsl(0, 0, 100),
  successSubtle: hsl(152, 50, 95),
  successSubtleForeground: hsl(152, 60, 24),
  warning: hsl(36, 90, 38),
  warningForeground: hsl(0, 0, 100),
  warningSubtle: hsl(40, 95, 94),
  warningSubtleForeground: hsl(33, 85, 28),
  destructive: hsl(0, 70, 46),
  destructiveForeground: hsl(0, 0, 100),
  destructiveSubtle: hsl(0, 85, 96),
  destructiveSubtleForeground: hsl(0, 72, 36),
  info: hsl(215, 80, 44),
  infoForeground: hsl(0, 0, 100),
  infoSubtle: hsl(213, 90, 95),
  infoSubtleForeground: hsl(216, 80, 34),
  ...BRAND,
  category: {
    organize: hsl(22, 80, 42),
    optimize: hsl(4, 72, 50),
    'convert-to': hsl(40, 85, 33),
    'convert-from': hsl(262, 70, 56),
    libreoffice: hsl(173, 65, 31),
    edit: hsl(222, 75, 55),
    security: hsl(152, 55, 34),
  },
  categorySubtle: {
    organize: hsl(24, 90, 95),
    optimize: hsl(4, 85, 96),
    'convert-to': hsl(43, 90, 94),
    'convert-from': hsl(262, 85, 96),
    libreoffice: hsl(173, 70, 94),
    edit: hsl(222, 90, 96),
    security: hsl(152, 50, 94),
  },
};

export const darkColors: ThemeColors = {
  background: hsl(258, 22, 7),
  foreground: hsl(255, 20, 96),
  card: hsl(257, 20, 10),
  cardForeground: hsl(255, 20, 96),
  popover: hsl(257, 20, 10),
  popoverForeground: hsl(255, 20, 96),
  border: hsl(255, 14, 17),
  input: hsl(255, 14, 19),
  ring: hsl(301, 76, 70),
  primary: hsl(301, 76, 64),
  primaryForeground: hsl(306, 78, 10),
  primaryHover: hsl(301, 82, 72),
  secondary: hsl(255, 14, 16),
  secondaryForeground: hsl(254, 12, 88),
  muted: hsl(255, 14, 15),
  mutedForeground: hsl(252, 9, 64),
  accent: hsl(303, 40, 18),
  accentForeground: hsl(301, 82, 85),
  success: hsl(152, 50, 52),
  successForeground: hsl(152, 60, 8),
  successSubtle: hsl(152, 45, 13),
  successSubtleForeground: hsl(152, 50, 68),
  warning: hsl(40, 92, 58),
  warningForeground: hsl(36, 90, 10),
  warningSubtle: hsl(38, 70, 13),
  warningSubtleForeground: hsl(42, 90, 70),
  destructive: hsl(0, 70, 62),
  destructiveForeground: hsl(0, 70, 8),
  destructiveSubtle: hsl(0, 50, 14),
  destructiveSubtleForeground: hsl(0, 80, 76),
  info: hsl(213, 85, 66),
  infoForeground: hsl(215, 80, 10),
  infoSubtle: hsl(215, 60, 14),
  infoSubtleForeground: hsl(212, 90, 76),
  ...BRAND,
  category: {
    organize: hsl(24, 85, 62),
    optimize: hsl(4, 80, 66),
    'convert-to': hsl(42, 90, 58),
    'convert-from': hsl(262, 80, 70),
    libreoffice: hsl(173, 60, 50),
    edit: hsl(222, 85, 68),
    security: hsl(152, 50, 52),
  },
  categorySubtle: {
    organize: hsl(24, 60, 15),
    optimize: hsl(4, 50, 15),
    'convert-to': hsl(42, 60, 14),
    'convert-from': hsl(262, 50, 17),
    libreoffice: hsl(173, 55, 13),
    edit: hsl(222, 55, 16),
    security: hsl(152, 45, 13),
  },
};

/** Returns the resolved color set for the active scheme. */
export const useColors = (): ThemeColors => {
  const { colorScheme } = useColorScheme();
  return colorScheme === 'dark' ? darkColors : lightColors;
};
