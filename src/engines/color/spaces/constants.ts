/**
 * Published constants for sRGB and the D65/CIE 1931 colour pipeline.
 *
 * These are literals with documented provenance, not values derived at runtime.
 * No ICC profile is involved: this is the fixed sRGB working space declared for
 * v0.12.0. The RGB↔XYZ matrices assume the sRGB/Rec.709 primaries, illuminant
 * D65 and the CIE 1931 2° standard observer, scaled so that D65 white has Y=1.
 */

/** IEC 61966-2-1 sRGB transfer constants. */
export const SRGB_EPSILON = 0.0031308;
export const SRGB_DECODE_THRESHOLD = 0.04045;
export const SRGB_SLOPE = 12.92;
export const SRGB_OFFSET = 0.055;
export const SRGB_DENOMINATOR = 1.055;
export const SRGB_GAMMA = 2.4;

/** Illuminant D65 in CIE XYZ, CIE 1931 2° observer. */
export const D65_X = 0.95047;
export const D65_Y = 1;
export const D65_Z = 1.08883;

/**
 * CIELAB piecewise constants. `f(t)` uses the linear branch for EVERY
 * `t <= ε`, including negative values: `(κt + 16)/116`. Negative XYZ is
 * therefore not rejected at this boundary; gamut policy applies only when
 * converting back toward RGB.
 */
export const CIELAB_EPSILON = 216 / 24389;
export const CIELAB_KAPPA = 24389 / 27;

/** Linear sRGB to XYZ (D65), row order X, Y, Z. */
export const RGB_TO_XYZ_D65 = [
  [0.4124564, 0.3575761, 0.1804375],
  [0.2126729, 0.7151522, 0.072175],
  [0.0193339, 0.119192, 0.9503041],
] as const;

/** XYZ (D65) to linear sRGB, row order R, G, B. */
export const XYZ_TO_RGB_D65 = [
  [3.2404542, -1.5371385, -0.4985314],
  [-0.969266, 1.8760108, 0.041556],
  [0.0556434, -0.2040259, 1.0572252],
] as const;
