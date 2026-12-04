/**
 * Color value contract for the color engine.
 *
 * Device-space values (RGB, CMYK, HSB saturation/value, spot tint) are finite
 * numbers in `[0, 1]`. CIELAB and LCH use their native units. The engine does
 * not accept 8-bit or 16-bit samples: normalising belongs to the adapter that
 * reads the host document; out-of-range and non-finite inputs are rejected,
 * never clamped. Computed values outside sRGB gamut are reported, never
 * silently clipped: `ExtendedLinearRgb` carries linear XYZ→RGB results and
 * `ExtendedRgbColor` carries encoded device results from mono/balance.
 * The two carriers are never mixed.
 *
 * A conversion result records which transform produced it. v2 keeps the v1
 * device-space RGB↔CMYK algebra unchanged and adds fixed sRGB/D65 colour
 * science. It is never presented as ICC colorimetry: `icc` stays `false` on
 * every transform.
 *
 * A spot color carries its ink identity and a tint. It is not a colorimetric
 * value, and v2 converts it in neither direction without an explicit ink
 * characterization, which this contract does not model. That refusal is a
 * result, not an exception.
 */

import type { Issue } from './issue';

export const COLOR_SPACES = ['rgb', 'cmyk', 'spot', 'xyz', 'lab', 'lch', 'hsb'] as const;

export type ColorSpace = (typeof COLOR_SPACES)[number];

/** Normalised RGB. Each channel is a finite number in `[0, 1]`. */
export interface RgbColor {
  readonly space: 'rgb';
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** Normalised CMYK. Each channel is a finite number in `[0, 1]`. */
export interface CmykColor {
  readonly space: 'cmyk';
  readonly c: number;
  readonly m: number;
  readonly y: number;
  readonly k: number;
}

/**
 * A spot ink at a tint. `inkName` is the ink identity; `tint` is normalised ink
 * coverage in `[0, 1]`. The pair is not convertible to a process space without
 * an ink characterization, so identity survives every operation.
 */
export interface SpotColor {
  readonly space: 'spot';
  readonly inkName: string;
  readonly tint: number;
}

/** CIE XYZ scaled so that D65 reference white has Y=1. */
export interface XyzColor {
  readonly space: 'xyz';
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** CIELAB in D65, with L* in [0,100] and a*,b* unbounded. */
export interface LabColor {
  readonly space: 'lab';
  readonly l: number;
  readonly a: number;
  readonly b: number;
}

/** Cylindrical CIELAB. `h` is null exactly when C* is at or below the achromatic threshold. */
export interface LchColor {
  readonly space: 'lch';
  readonly l: number;
  readonly c: number;
  readonly h: number | null;
}

/** Device HSB: hue in [0,360), saturation and value in [0,1]. */
export interface HsbColor {
  readonly space: 'hsb';
  readonly h: number;
  readonly s: number;
  readonly b: number;
}

export type ColorValue =
  RgbColor | CmykColor | SpotColor | XyzColor | LabColor | LchColor | HsbColor;

/**
 * Device-space out-of-gamut carrier produced by mono and balance operations.
 *
 * `r/g/b` are ENCODED device values: the input was a normalised `RgbColor` and
 * the algebra never applied an sRGB transfer function. This carrier is NOT a
 * ColorValue, NOT a ColorSpace and NOT accepted by validateColorValue. Values
 * are preserved verbatim; clipping is an explicit materialisation policy,
 * never an implicit conversion.
 */
export interface ExtendedRgbColor {
  readonly space: 'rgb-extended';
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly overflow: readonly ('r' | 'g' | 'b')[];
  readonly gamut: 'out';
}

/**
 * Colorimetric out-of-gamut carrier produced by XYZ→RGB.
 *
 * `r/g/b` are LINEAR sRGB components returned by the XYZ→RGB matrix, before
 * `srgbEncode`. Negative bases are valid here and encoding is undefined for
 * them. This type is deliberately distinct from `ExtendedRgbColor`: no single
 * carrier may represent both linear and device-encoded values.
 */
export interface ExtendedLinearRgb {
  readonly space: 'rgb-linear-extended';
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly overflow: readonly ('r' | 'g' | 'b')[];
  readonly gamut: 'out';
}

/** Explicit materialisation policy: there is deliberately no default. */
export type GamutPolicy =
  | { readonly mode: 'reject' }
  | { readonly mode: 'clip'; readonly acknowledged: true }
  | { readonly mode: 'preserve-f32' };

/** Version of the behavior this engine records in every conversion result. */
export const COLOR_ENGINE_VERSION = '2';

/**
 * Public transform vocabulary. `srgb-decode` and `srgb-encode` are internal
 * provenance primitives used by the colorimetric transforms; the dispatcher
 * never emits them as a top-level result id. Every other id names a declared
 * conversion path, and composite ids record their exact pivot chain.
 */
export const COLOR_TRANSFORM_IDS = [
  'identity',
  'device-rgb-cmyk',
  'srgb-decode',
  'srgb-encode',
  'srgb-xyz',
  'xyz-srgb',
  'xyz-lab',
  'lab-xyz',
  'lab-lch',
  'lch-lab',
  'rgb-hsb',
  'hsb-rgb',
  'srgb-xyz-lab',
  'lab-xyz-srgb',
  'srgb-xyz-lab-lch',
  'lch-lab-xyz-srgb',
  'lch-lab-xyz-srgb-hsb',
  'hsb-srgb-xyz-lab-lch',
  'xyz-srgb-hsb',
  'hsb-srgb-xyz',
] as const;

export type ColorTransformId = (typeof COLOR_TRANSFORM_IDS)[number];

/**
 * `none` for identity, `device-approximation` for device-space algebra, and
 * `colorimetric` for the fixed sRGB/D65 transforms. `icc` stays false for all
 * of them: this engine never applies an ICC profile.
 */
export type Colorimetry = 'none' | 'device-approximation' | 'colorimetric';

/** Provenance of one conversion result. */
export interface ColorTransform {
  readonly id: ColorTransformId;
  readonly version: string;
  readonly colorimetry: Colorimetry;
  /** This engine never applies an ICC profile; the field is always `false`. */
  readonly icc: false;
}

export const IDENTITY_TRANSFORM: ColorTransform = {
  id: 'identity',
  version: COLOR_ENGINE_VERSION,
  colorimetry: 'none',
  icc: false,
};

export const DEVICE_RGB_CMYK_TRANSFORM: ColorTransform = {
  id: 'device-rgb-cmyk',
  version: COLOR_ENGINE_VERSION,
  colorimetry: 'device-approximation',
  icc: false,
};

export const SRGB_DECODE_TRANSFORM: ColorTransform = {
  id: 'srgb-decode',
  version: COLOR_ENGINE_VERSION,
  colorimetry: 'colorimetric',
  icc: false,
};

export const SRGB_ENCODE_TRANSFORM: ColorTransform = {
  id: 'srgb-encode',
  version: COLOR_ENGINE_VERSION,
  colorimetry: 'colorimetric',
  icc: false,
};

function makeTransform(id: ColorTransformId, colorimetry: Colorimetry): ColorTransform {
  return { id, version: COLOR_ENGINE_VERSION, colorimetry, icc: false };
}

/** Primitive sRGB/D65 colour paths. None of them applies an ICC profile. */
export const SRGB_XYZ_TRANSFORM = makeTransform('srgb-xyz', 'colorimetric');
export const XYZ_SRGB_TRANSFORM = makeTransform('xyz-srgb', 'colorimetric');
export const XYZ_LAB_TRANSFORM = makeTransform('xyz-lab', 'colorimetric');
export const LAB_XYZ_TRANSFORM = makeTransform('lab-xyz', 'colorimetric');
export const LAB_LCH_TRANSFORM = makeTransform('lab-lch', 'colorimetric');
export const LCH_LAB_TRANSFORM = makeTransform('lch-lab', 'colorimetric');

/** HSB is a device space, so any chain containing it is a device approximation. */
export const RGB_HSB_TRANSFORM = makeTransform('rgb-hsb', 'device-approximation');
export const HSB_RGB_TRANSFORM = makeTransform('hsb-rgb', 'device-approximation');

/** Declared composite paths. The id records the exact pivot chain. */
export const SRGB_XYZ_LAB_TRANSFORM = makeTransform('srgb-xyz-lab', 'colorimetric');
export const LAB_XYZ_SRGB_TRANSFORM = makeTransform('lab-xyz-srgb', 'colorimetric');
export const SRGB_XYZ_LAB_LCH_TRANSFORM = makeTransform('srgb-xyz-lab-lch', 'colorimetric');
export const LCH_LAB_XYZ_SRGB_TRANSFORM = makeTransform('lch-lab-xyz-srgb', 'colorimetric');
export const LCH_LAB_XYZ_SRGB_HSB_TRANSFORM = makeTransform(
  'lch-lab-xyz-srgb-hsb',
  'device-approximation',
);
export const HSB_SRGB_XYZ_LAB_LCH_TRANSFORM = makeTransform(
  'hsb-srgb-xyz-lab-lch',
  'device-approximation',
);
export const XYZ_SRGB_HSB_TRANSFORM = makeTransform('xyz-srgb-hsb', 'device-approximation');
export const HSB_SRGB_XYZ_TRANSFORM = makeTransform('hsb-srgb-xyz', 'device-approximation');

export interface ColorConversionRequest {
  readonly source: ColorValue;
  readonly target: ColorSpace;
}

/**
 * A converted result owns a color and the transform that produced it; a
 * rejected result owns diagnostics only, so a partially converted value never
 * escapes.
 */
export type ColorConversionResult =
  | {
      readonly status: 'converted';
      readonly color: ColorValue;
      readonly transform: ColorTransform;
      readonly issues: readonly Issue[];
    }
  | {
      readonly status: 'out-of-gamut';
      /** Discriminated by `space`: linear colourimetric or encoded device values. */
      readonly extended: ExtendedLinearRgb | ExtendedRgbColor;
      readonly transform: ColorTransform;
      readonly issues: readonly Issue[];
    }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };
