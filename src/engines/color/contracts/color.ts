/**
 * Color value contract for the color engine.
 *
 * Every value is a device-space number in `[0, 1]`. The engine does not accept
 * 8-bit or 16-bit samples: normalising belongs to the adapter that reads the
 * host document; out-of-range and non-finite values are rejected, never clamped;
 * clipping exists only as an explicit caller decision outside this engine.
 *
 * A conversion result records which transform produced it. v1 provides only
 * device-space algebra between RGB and CMYK and labels it
 * `device-approximation`; it is never presented as ICC colorimetry. `icc` is
 * `false` on every v1 transform.
 *
 * A spot color carries its ink identity and a tint. It is not a colorimetric
 * value, and v1 converts it in neither direction without an explicit ink
 * characterization, which this contract does not model. That refusal is a
 * result, not an exception.
 */

import type { Issue } from './issue';

export const COLOR_SPACES = ['rgb', 'cmyk', 'spot'] as const;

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

export type ColorValue = RgbColor | CmykColor | SpotColor;

/** Version of the behavior this engine records in every conversion result. */
export const COLOR_ENGINE_VERSION = '1';

export const COLOR_TRANSFORM_IDS = ['identity', 'device-rgb-cmyk'] as const;

export type ColorTransformId = (typeof COLOR_TRANSFORM_IDS)[number];

/**
 * `none` for an identity conversion; `device-approximation` for device-space
 * algebra that is not colorimetric. There is no ICC branch in v1.
 */
export type Colorimetry = 'none' | 'device-approximation';

/** Provenance of one conversion result. */
export interface ColorTransform {
  readonly id: ColorTransformId;
  readonly version: string;
  readonly colorimetry: Colorimetry;
  /** v1 never applies an ICC profile; the field is always `false`. */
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
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };
