/**
 * On-device filter definitions for the scanner's enhance step (TODO.md
 * Phase 2). Everything renders through ONE SkSL "grade" shader — each named
 * filter is just a preset of its uniforms, and the user's slider adjustments
 * compose on top of whichever preset is active. Spatial work the shader can't
 * do pointwise (noise-reduction blur, the illumination estimate for
 * flat-field division) is prepared as image pre-passes by enhanceEngine.ts.
 *
 * This module is deliberately Skia-free: it's pure data + math, so filter
 * recipes and uniform resolution stay unit-testable in Node.
 */

/** The 11 roadmap filters plus the one-tap default. */
export type FilterId =
  | 'auto'
  | 'original'
  | 'color'
  | 'magic-color'
  | 'bw'
  | 'grayscale'
  | 'lighten'
  | 'darken'
  | 'high-contrast'
  | 'text'
  | 'magazine'
  | 'photo';

/** Per-page enhancement state: active filter + user adjustments. */
export interface PageEnhancement {
  filter: FilterId;
  /** −1..1, additive light shift. */
  brightness: number;
  /** −1..1, scales contrast around mid-gray. */
  contrast: number;
  /** 0..1, unsharp-mask amount on top of the preset. */
  sharpness: number;
  /** −1..1, added to the preset's saturation. */
  saturation: number;
  /** −1..1, cool → warm. */
  whiteBalance: number;
  noiseReduction: boolean;
  /**
   * Horizontal mirror, baked as an image pre-pass (not a shader uniform).
   * CAUTION: corners detected on the unflipped pixels must be mirrored with
   * quad.mirrorQuadH at submit time — see review.tsx createPdf.
   */
  flipH: boolean;
  shadowRemoval: boolean;
  backgroundClean: boolean;
  /** Geometry-only: insets the crop quad — never touches pixels. */
  borderCleanup: boolean;
}

export const defaultEnhancement = (): PageEnhancement => ({
  filter: 'auto',
  brightness: 0,
  contrast: 0,
  sharpness: 0,
  saturation: 0,
  whiteBalance: 0,
  noiseReduction: false,
  flipH: false,
  shadowRemoval: false,
  backgroundClean: false,
  borderCleanup: false,
});

/**
 * Histogram-derived parameters for auto white/black-point normalization,
 * computed once per page from a small snapshot (enhanceEngine.computeAutoParams).
 */
export interface AutoEnhanceParams {
  /** Per-channel white-point gains (255 / p99 of each channel). */
  gains: [number, number, number];
  /** Black point, 0..1 (p1 of luminance). */
  black: number;
}

/** Preset uniform values one filter contributes before user adjustments. */
interface FilterParams {
  /** Pull gains/black from the page's AutoEnhanceParams. */
  useAutoGains: boolean;
  saturation: number;
  contrast: number;
  brightness: number;
  gamma: number;
  sCurve: number;
  /** 0..1 strength of illumination flattening (background division). */
  flatField: number;
  /** 0 disables thresholding; otherwise the soft-threshold center. */
  threshold: number;
  thresholdSoftness: number;
  sharpen: number;
  /** 0..1 push of near-white pixels to pure white. */
  bgWhiten: number;
  /** 0..1 mix toward luminance. */
  grayscale: number;
}

const NEUTRAL: FilterParams = {
  useAutoGains: false,
  saturation: 1,
  contrast: 1,
  brightness: 0,
  gamma: 1,
  sCurve: 0,
  flatField: 0,
  threshold: 0,
  thresholdSoftness: 0.15,
  sharpen: 0,
  bgWhiten: 0,
  grayscale: 0,
};

/**
 * The recipes. Values were reasoned from what each mode must achieve and are
 * expected to get a tuning pass on real documents:
 * - B&W mirrors the backend's AdaptiveThreshold(0, 0.15) spirit: flatten
 *   illumination first, then soft-threshold to near-binary.
 * - Text keeps a wider threshold band so glyph edges stay antialiased
 *   instead of crumbling to bitmap staircases.
 * - Magic Color = full histogram normalize + saturation + S-curve, the
 *   "make it pop" look; Color is its gentler sibling.
 */
const PRESETS: Record<FilterId, FilterParams> = {
  original: { ...NEUTRAL },
  auto: { ...NEUTRAL, useAutoGains: true, contrast: 1.08, sharpen: 0.3 },
  color: { ...NEUTRAL, useAutoGains: true, saturation: 1.15, contrast: 1.1 },
  'magic-color': {
    ...NEUTRAL,
    useAutoGains: true,
    saturation: 1.3,
    sCurve: 0.5,
    brightness: 0.03,
  },
  bw: { ...NEUTRAL, flatField: 1, grayscale: 1, threshold: 0.55, thresholdSoftness: 0.12 },
  grayscale: { ...NEUTRAL, grayscale: 1 },
  lighten: { ...NEUTRAL, brightness: 0.12, gamma: 0.85 },
  darken: { ...NEUTRAL, brightness: -0.1, gamma: 1.15 },
  'high-contrast': { ...NEUTRAL, contrast: 1.5, saturation: 0.9 },
  text: {
    ...NEUTRAL,
    flatField: 1,
    grayscale: 1,
    contrast: 1.2,
    sharpen: 0.8,
    threshold: 0.5,
    thresholdSoftness: 0.3,
  },
  magazine: { ...NEUTRAL, useAutoGains: true, saturation: 1.2, sCurve: 0.4, sharpen: 0.5 },
  photo: { ...NEUTRAL, saturation: 1.05, contrast: 1.05 },
};

/** Carousel display order — matches the roadmap's list, Auto first. */
export const FILTER_ORDER: FilterId[] = [
  'auto',
  'original',
  'color',
  'magic-color',
  'bw',
  'grayscale',
  'lighten',
  'darken',
  'high-contrast',
  'text',
  'magazine',
  'photo',
];

export const FILTER_LABELS: Record<FilterId, string> = {
  auto: 'Auto',
  original: 'Original',
  color: 'Color',
  'magic-color': 'Magic Color',
  bw: 'B&W',
  grayscale: 'Grayscale',
  lighten: 'Lighten',
  darken: 'Darken',
  'high-contrast': 'High Contrast',
  text: 'Text',
  magazine: 'Magazine',
  photo: 'Photo',
};

/**
 * True when the enhancement changes no pixels — the page can ship its
 * original upload with no bake. borderCleanup is excluded on purpose: it
 * only moves the crop quad.
 */
export const isNeutralEnhancement = (e: PageEnhancement): boolean =>
  e.filter === 'original' &&
  e.brightness === 0 &&
  e.contrast === 0 &&
  e.sharpness === 0 &&
  e.saturation === 0 &&
  e.whiteBalance === 0 &&
  !e.noiseReduction &&
  !e.flipH &&
  !e.shadowRemoval &&
  !e.backgroundClean;

/**
 * Named uniforms for the grade shader. `sharpenStep` is the unsharp sample
 * offset in destination pixels — callers must scale it with resolution
 * (longEdge / 1200) so preview and full-res export sharpen identically.
 */
export interface GradeUniforms {
  // Index signature so the record satisfies Skia's declarative `Uniforms`
  // prop type without a cast at every call site.
  [name: string]: number | number[];
  gains: [number, number, number];
  black: number;
  brightness: number;
  contrast: number;
  saturation: number;
  gamma: number;
  sCurve: number;
  temp: number;
  sharpen: number;
  sharpenStep: number;
  flatField: number;
  threshold: number;
  thresholdSoftness: number;
  bgWhiten: number;
  grayscale: number;
}

/**
 * Declaration order in GRADE_SKSL — makeShaderWithChildren takes a flat
 * number[] and Skia maps it positionally, so this list is load-bearing.
 */
export const GRADE_UNIFORM_ORDER: (keyof GradeUniforms)[] = [
  'gains',
  'black',
  'brightness',
  'contrast',
  'saturation',
  'gamma',
  'sCurve',
  'temp',
  'sharpen',
  'sharpenStep',
  'flatField',
  'threshold',
  'thresholdSoftness',
  'bgWhiten',
  'grayscale',
];

/** Flattens named uniforms into the positional array Skia expects. */
export const flattenGradeUniforms = (u: GradeUniforms): number[] => {
  const out: number[] = [];
  for (const key of GRADE_UNIFORM_ORDER) {
    const v = u[key];
    if (Array.isArray(v)) out.push(...v);
    else out.push(v);
  }
  return out;
};

// Defined BEFORE resolveGradeUniforms on purpose: the worklet plugin captures
// a worklet's closure at definition time, so a helper declared later in the
// module would be captured uninitialized.
const clamp = (v: number, lo: number, hi: number) => {
  'worklet';
  return Math.min(hi, Math.max(lo, v));
};

/**
 * Composes a filter preset with the user's adjustments into shader uniforms.
 * The composition rules keep sliders meaningful on every preset: brightness
 * adds, contrast scales the preset's own contrast, saturation adds onto the
 * preset's, sharpness adds onto the preset's unsharp amount.
 */
export const resolveGradeUniforms = (
  e: PageEnhancement,
  auto: AutoEnhanceParams | undefined,
  sharpenStep: number
): GradeUniforms => {
  'worklet';
  const p = PRESETS[e.filter] ?? PRESETS.original;
  const useAuto = p.useAutoGains && auto !== undefined;
  return {
    gains: useAuto ? auto.gains : [1, 1, 1],
    black: useAuto ? auto.black : 0,
    brightness: clamp(p.brightness + e.brightness * 0.35, -1, 1),
    contrast: clamp(p.contrast * (1 + e.contrast * 0.6), 0.2, 3),
    saturation: clamp(p.saturation + e.saturation, 0, 3),
    gamma: p.gamma,
    sCurve: p.sCurve,
    temp: clamp(e.whiteBalance, -1, 1),
    sharpen: clamp(p.sharpen + e.sharpness, 0, 2),
    sharpenStep,
    flatField: Math.max(p.flatField, e.shadowRemoval ? 0.9 : 0),
    threshold: p.threshold,
    thresholdSoftness: p.thresholdSoftness,
    bgWhiten: Math.max(p.bgWhiten, e.backgroundClean ? 0.8 : 0),
    grayscale: p.grayscale,
  };
};

/**
 * Whether the enhancement needs the blurred-background child shader. Skia
 * evaluates children lazily per-pixel, but building the background image is
 * an engine pre-pass worth skipping when no recipe reads it.
 */
export const needsBackground = (e: PageEnhancement): boolean =>
  resolveGradeUniforms(e, undefined, 1).flatField > 0;

/**
 * The single grade shader. Stage order is deliberate and mirrors the classic
 * scan-cleanup pipeline: sharpen the raw signal first, flatten illumination,
 * THEN stretch/grade tones (so the stretch operates on shadow-free input),
 * and threshold/whiten last (they consume the final tone curve).
 *
 * `background` must be a heavily blurred copy of `image` in identical
 * coordinates — enhanceEngine builds it with sigma ≈ longEdge/40.
 */
export const GRADE_SKSL = `
uniform shader image;
uniform shader background;

uniform float3 gains;
uniform float black;
uniform float brightness;
uniform float contrast;
uniform float saturation;
uniform float gamma;
uniform float sCurve;
uniform float temp;
uniform float sharpen;
uniform float sharpenStep;
uniform float flatField;
uniform float threshold;
uniform float thresholdSoftness;
uniform float bgWhiten;
uniform float grayscale;

half4 main(float2 xy) {
  float3 lumaW = float3(0.2126, 0.7152, 0.0722);
  float3 c = image.eval(xy).rgb;

  // Unsharp mask against the 4-neighbor average.
  if (sharpen > 0.0) {
    float2 dx = float2(sharpenStep, 0.0);
    float2 dy = float2(0.0, sharpenStep);
    float3 nb = (image.eval(xy + dx).rgb + image.eval(xy - dx).rgb +
                 image.eval(xy + dy).rgb + image.eval(xy - dy).rgb) * 0.25;
    c = c + (c - nb) * sharpen;
  }

  // Flat-field division: cancel smooth illumination (lamp shadows) by
  // normalizing against the blurred background estimate. The 0.15 floor
  // stops division blow-ups in genuinely dark regions.
  if (flatField > 0.0) {
    float bg = dot(background.eval(xy).rgb, lumaW);
    float3 flattened = c * (0.92 / max(bg, 0.15));
    c = mix(c, flattened, flatField);
  }

  // White/black-point stretch (identity when gains=1, black=0).
  c = (c * gains - float3(black)) / max(1.0 - black, 0.05);

  // White balance: warm raises red, lowers blue.
  c.r = c.r * (1.0 + 0.15 * temp);
  c.b = c.b * (1.0 - 0.15 * temp);

  // Saturation around luminance, then optional collapse to grayscale.
  float luma = dot(c, lumaW);
  c = mix(float3(luma), c, saturation);
  c = mix(c, float3(dot(c, lumaW)), grayscale);

  // Tone: contrast about mid-gray, brightness, gamma, gentle S-curve.
  c = (c - 0.5) * contrast + 0.5;
  c = c + brightness;
  c = clamp(c, 0.0, 1.0);
  c = pow(c, float3(gamma));
  c = mix(c, c * c * (3.0 - 2.0 * c), sCurve);

  // Near-binary soft threshold (B&W / Text modes).
  if (threshold > 0.0) {
    float v = dot(c, lumaW);
    float t = smoothstep(threshold - thresholdSoftness, threshold + thresholdSoftness, v);
    c = float3(t);
  }

  // Background cleaning: push already-bright paper to pure white.
  if (bgWhiten > 0.0) {
    float v = dot(c, lumaW);
    float w = smoothstep(0.78, 0.92, v) * bgWhiten;
    c = mix(c, float3(1.0), w);
  }

  return half4(half3(clamp(c, 0.0, 1.0)), 1.0);
}
`;
