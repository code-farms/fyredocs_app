import { useColorScheme } from 'nativewind';

/**
 * Resolved color values for inline props (icon `color=`, ActivityIndicator,
 * SVG, LinearGradient) that can't consume NativeWind classes. Mirrors the
 * design tokens in global.css. RN's color parser wants comma-form hsl().
 */

const hsl = (h: number, s: number, l: number) => `hsl(${h}, ${s}%, ${l}%)`;

/** Returns an alpha variant of an `hsl(h, s%, l%)` string as `hsla(...)`. */
export const withAlpha = (color: string, alpha: number): string => {
  const m = color.match(/hsl\(\s*([\d.]+),\s*([\d.]+)%,\s*([\d.]+)%\s*\)/);
  if (!m) return color;
  return `hsla(${m[1]}, ${m[2]}%, ${m[3]}%, ${alpha})`;
};

export interface ThemeColors {
  background: string;
  foreground: string;
  card: string;
  border: string;
  input: string;
  primary: string;
  primaryForeground: string;
  primaryHover: string;
  secondary: string;
  muted: string;
  mutedForeground: string;
  accent: string;
  accentForeground: string;
  success: string;
  successSubtle: string;
  warning: string;
  destructive: string;
  info: string;
  // brand ramp (static across schemes)
  brand400: string;
  brand500: string;
  brand600: string;
  brand700: string;
  // category accents
  category: Record<
    'organize' | 'optimize' | 'convert-to' | 'convert-from' | 'libreoffice' | 'edit' | 'security',
    string
  >;
}

const BRAND = {
  brand400: hsl(301, 76, 64),
  brand500: hsl(302, 82, 50),
  brand600: hsl(302, 86, 41),
  brand700: hsl(303, 84, 33),
};

export const lightColors: ThemeColors = {
  background: hsl(255, 20, 98),
  foreground: hsl(256, 18, 10),
  card: hsl(0, 0, 100),
  border: hsl(254, 12, 90),
  input: hsl(254, 12, 88),
  primary: hsl(302, 86, 41),
  primaryForeground: hsl(0, 0, 100),
  primaryHover: hsl(303, 84, 33),
  secondary: hsl(255, 16, 94),
  muted: hsl(255, 16, 95),
  mutedForeground: hsl(252, 7, 44),
  accent: hsl(301, 92, 96),
  accentForeground: hsl(303, 84, 30),
  success: hsl(152, 55, 34),
  successSubtle: hsl(152, 50, 95),
  warning: hsl(36, 90, 38),
  destructive: hsl(0, 70, 46),
  info: hsl(215, 80, 44),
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
};

export const darkColors: ThemeColors = {
  background: hsl(258, 22, 7),
  foreground: hsl(255, 20, 96),
  card: hsl(257, 20, 10),
  border: hsl(255, 14, 17),
  input: hsl(255, 14, 19),
  primary: hsl(301, 76, 64),
  primaryForeground: hsl(306, 78, 10),
  primaryHover: hsl(301, 82, 72),
  secondary: hsl(255, 14, 16),
  muted: hsl(255, 14, 15),
  mutedForeground: hsl(252, 9, 64),
  accent: hsl(303, 40, 18),
  accentForeground: hsl(301, 82, 85),
  success: hsl(152, 50, 52),
  successSubtle: hsl(152, 45, 13),
  warning: hsl(40, 92, 58),
  destructive: hsl(0, 70, 62),
  info: hsl(213, 85, 66),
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
};

/** Returns the resolved color set for the active scheme. */
export const useColors = (): ThemeColors => {
  const { colorScheme } = useColorScheme();
  return colorScheme === 'dark' ? darkColors : lightColors;
};
