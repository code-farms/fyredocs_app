/**
 * Hex ↔ HSL for the annotation colour picker (Phase 7). PURE.
 *
 * Sliders need a perceptually navigable space; the model stores `#rrggbb`
 * because that is what Skia, the PDF writers and XFDF all consume. This is
 * the only conversion layer, and it is deliberately round-trip stable so
 * dragging a slider and letting go cannot drift the colour.
 *
 * Ink is CONTENT, not theme (see DESIGN.md): a picked colour is baked into
 * exported pixels, so it must never shift with the colour scheme.
 */

export interface Hsl {
  /** 0..360. Achromatic colours report 0 — see hexToHsl. */
  h: number;
  /** 0..100 */
  s: number;
  /** 0..100 */
  l: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Expands #abc, tolerates a missing '#' and surrounding space. Returns null
 *  for anything that isn't 3- or 6-digit hex. */
const normalizeHex = (hex: string): string | null => {
  const s = hex.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{3}$/.test(s)) return s.split('').map((c) => c + c).join('');
  if (/^[0-9a-f]{6}$/.test(s)) return s;
  return null;
};

/** `#rrggbb` → 0..255 triple, or null when the input isn't a hex colour. */
export const hexToRgb = (hex: string): [number, number, number] | null => {
  const s = normalizeHex(hex);
  if (!s) return null;
  return [
    Number.parseInt(s.slice(0, 2), 16),
    Number.parseInt(s.slice(2, 4), 16),
    Number.parseInt(s.slice(4, 6), 16),
  ];
};

export const rgbToHex = (r: number, g: number, b: number): string => {
  const to2 = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${to2(r)}${to2(g)}${to2(b)}`;
};

/**
 * `#rrggbb` → HSL. Returns null for malformed input so callers can keep the
 * previous colour rather than snapping to black.
 *
 * Greys have no meaningful hue, so they report h = 0 with s = 0. The picker
 * must therefore keep its own hue state while the user drags saturation to
 * zero and back — reading hue back off a grey would reset the slider.
 */
export const hexToHsl = (hex: string): Hsl | null => {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const [r, g, b] = rgb.map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;

  if (d === 0) return { h: 0, s: 0, l: l * 100 };

  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s: s * 100, l: l * 100 };
};

/** HSL → `#rrggbb`. Inputs are clamped (and hue wrapped), so slider values
 *  never need sanitising at the call site. */
export const hslToHex = (h: number, s: number, l: number): string => {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 100) / 100;
  const lig = clamp(l, 0, 100) / 100;

  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;

  let rgb: [number, number, number];
  if (hue < 60) rgb = [c, x, 0];
  else if (hue < 120) rgb = [x, c, 0];
  else if (hue < 180) rgb = [0, c, x];
  else if (hue < 240) rgb = [0, x, c];
  else if (hue < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];

  return rgbToHex((rgb[0] + m) * 255, (rgb[1] + m) * 255, (rgb[2] + m) * 255);
};

/** True when a string is a colour the model can store. */
export const isHexColor = (hex: string): boolean => normalizeHex(hex) !== null;
