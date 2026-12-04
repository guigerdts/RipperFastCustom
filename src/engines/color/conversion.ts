/**
 * Device-space color conversion.
 *
 * The RGB <-> CMYK formulas below are the standard naive device conversion:
 *
 *   k = 1 - max(r, g, b)
 *   c = (1 - r - k) / (1 - k), and likewise m and y, when k < 1
 *   r = (1 - c) * (1 - k), and likewise g and b
 *
 * This is algebra on normalised device values. It is not colorimetry, it uses
 * no ICC profile and it makes no claim about printed appearance. Every result
 * records `device-approximation` and `icc: false` so the distinction cannot be
 * lost downstream.
 *
 * No value is rounded and no value is clamped. Inputs outside `[0, 1]` or
 * non-finite are rejected with diagnostics instead of being silently clipped.
 * Spot inks are never converted to a process space: identity and tint are
 * preserved, and a cross-space request is rejected because v1 models no ink
 * characterization.
 */

import {
  COLOR_SPACES,
  DEVICE_RGB_CMYK_TRANSFORM,
  HSB_RGB_TRANSFORM,
  HSB_SRGB_XYZ_LAB_LCH_TRANSFORM,
  HSB_SRGB_XYZ_TRANSFORM,
  IDENTITY_TRANSFORM,
  LAB_LCH_TRANSFORM,
  LAB_XYZ_SRGB_TRANSFORM,
  LAB_XYZ_TRANSFORM,
  LCH_LAB_TRANSFORM,
  LCH_LAB_XYZ_SRGB_HSB_TRANSFORM,
  LCH_LAB_XYZ_SRGB_TRANSFORM,
  RGB_HSB_TRANSFORM,
  SRGB_XYZ_LAB_LCH_TRANSFORM,
  SRGB_XYZ_LAB_TRANSFORM,
  SRGB_XYZ_TRANSFORM,
  XYZ_LAB_TRANSFORM,
  XYZ_SRGB_HSB_TRANSFORM,
  XYZ_SRGB_TRANSFORM,
} from './contracts/color';
import type {
  CmykColor,
  ColorConversionRequest,
  ColorConversionResult,
  ColorSpace,
  ColorTransform,
  ColorValue,
  RgbColor,
} from './contracts/color';
import { createIssue, toJsonValue, type Issue } from './contracts/issue';
import { asRecord, validateColorValue } from './validation';
import { labToXyz, xyzToLab } from './spaces/lab';
import { labToLch, lchToLab } from './spaces/lch';
import { hsbToRgb, lchToHsb, rgbToHsb } from './spaces/hsb';
import { rgbToXyz, xyzToRgb } from './spaces/xyz';

export { validateColorValue } from './validation';

function isColorSpace(value: unknown): value is ColorSpace {
  return typeof value === 'string' && (COLOR_SPACES as readonly string[]).includes(value);
}

function converted(color: ColorValue, transform: ColorTransform): ColorConversionResult {
  return { status: 'converted', color, transform, issues: [] };
}

function rejected(issue: Issue): ColorConversionResult {
  return { status: 'rejected', issues: [issue] };
}

/**
 * The naive device conversion. `k === 1` is exactly the black case, where the
 * chromatic channels are 0 by definition and `1 - k` is zero.
 */
function rgbToCmyk(rgb: RgbColor): CmykColor {
  const k = 1 - Math.max(rgb.r, rgb.g, rgb.b);
  if (k === 1) return { space: 'cmyk', c: 0, m: 0, y: 0, k: 1 };
  const ink = 1 - k;
  return {
    space: 'cmyk',
    c: (1 - rgb.r - k) / ink,
    m: (1 - rgb.g - k) / ink,
    y: (1 - rgb.b - k) / ink,
    k,
  };
}

function cmykToRgb(cmyk: CmykColor): RgbColor {
  const paper = 1 - cmyk.k;
  return {
    space: 'rgb',
    r: (1 - cmyk.c) * paper,
    g: (1 - cmyk.m) * paper,
    b: (1 - cmyk.y) * paper,
  };
}

function spotConversionUnsupported(
  message: string,
  offendingValue: unknown,
  details: Readonly<Record<string, string>>,
): ColorConversionResult {
  return rejected(
    createIssue('color.spot_conversion_unsupported', message, {
      offendingValue: toJsonValue(offendingValue),
      expected: 'an explicit ink characterization, which schema v1 does not model',
      parameter: 'target',
      details,
    }),
  );
}

/**
 * Converts a color to `target`.
 *
 * - identity (same space) returns a copy and the identity transform;
 * - RGB <-> CMYK applies the unchanged documented device conversion;
 * - sRGB/D65 and HSB paths are dispatched from a static table, with each
 *   composite id recording its exact pivot chain;
 * - any cross-space request involving a spot ink is rejected, never guessed.
 *
 * Invalid inputs are rejected before any arithmetic runs. No path is inferred
 * at runtime and no gamut value is clipped by the dispatcher.
 */
export function convertColor(request: ColorConversionRequest): ColorConversionResult {
  const envelope = asRecord(request);
  if (envelope === undefined) {
    return rejected(
      createIssue('color.invalid_value', 'A conversion request must be an object.', {
        offendingValue: toJsonValue(request),
        expected: 'a request with source and target',
      }),
    );
  }

  const target = envelope.target;
  if (!isColorSpace(target)) {
    return rejected(
      createIssue('color.unsupported_target', 'Unknown conversion target space.', {
        offendingValue: toJsonValue(target),
        expected: COLOR_SPACES.join(' | '),
        parameter: 'target',
      }),
    );
  }

  const issues = validateColorValue(envelope.source);
  if (issues.length > 0) return { status: 'rejected', issues };

  const source = request.source;

  if (source.space === 'spot') {
    if (target === 'spot') return converted(source, IDENTITY_TRANSFORM);
    return spotConversionUnsupported(
      'A spot ink cannot be converted to a process space without an explicit ink characterization.',
      { inkName: source.inkName, target },
      { inkName: source.inkName, target },
    );
  }

  if (target === 'spot') {
    return spotConversionUnsupported(
      'A process color cannot be converted to a spot ink without a declared ink identity.',
      target,
      { target },
    );
  }

  if (source.space === target) return converted(source, IDENTITY_TRANSFORM);
  if (source.space === 'rgb' && target === 'cmyk') {
    return converted(rgbToCmyk(source), DEVICE_RGB_CMYK_TRANSFORM);
  }
  if (source.space === 'cmyk' && target === 'rgb') {
    return converted(cmykToRgb(source), DEVICE_RGB_CMYK_TRANSFORM);
  }

  // Static dispatch table. Every path below is declared: no runtime graph
  // search, no implicit pivot and no silent gamut policy.
  if (source.space === 'rgb' && target === 'xyz') {
    const result = rgbToXyz(source);
    return result.status === 'converted'
      ? converted(result.color, SRGB_XYZ_TRANSFORM)
      : { status: 'rejected', issues: result.issues };
  }
  if (source.space === 'xyz' && target === 'rgb') {
    const result = xyzToRgb(source);
    if (result.status === 'out-of-gamut') {
      return {
        status: 'out-of-gamut',
        extended: result.extended,
        transform: XYZ_SRGB_TRANSFORM,
        issues: result.issues,
      };
    }
    return result.status === 'converted'
      ? converted(result.color, XYZ_SRGB_TRANSFORM)
      : { status: 'rejected', issues: result.issues };
  }
  if (source.space === 'xyz' && target === 'lab') {
    const result = xyzToLab(source);
    return result.status === 'converted'
      ? converted(result.color, XYZ_LAB_TRANSFORM)
      : { status: 'rejected', issues: result.issues };
  }
  if (source.space === 'lab' && target === 'xyz') {
    const result = labToXyz(source);
    return result.status === 'converted'
      ? converted(result.color, LAB_XYZ_TRANSFORM)
      : { status: 'rejected', issues: result.issues };
  }
  if (source.space === 'lab' && target === 'lch') {
    const result = labToLch(source);
    return result.status === 'converted'
      ? converted(result.color, LAB_LCH_TRANSFORM)
      : { status: 'rejected', issues: result.issues };
  }
  if (source.space === 'lch' && target === 'lab') {
    const result = lchToLab(source);
    return result.status === 'converted'
      ? converted(result.color, LCH_LAB_TRANSFORM)
      : { status: 'rejected', issues: result.issues };
  }
  if (source.space === 'rgb' && target === 'hsb') {
    const result = rgbToHsb(source);
    return result.status === 'converted'
      ? converted(result.color, RGB_HSB_TRANSFORM)
      : { status: 'rejected', issues: result.issues };
  }
  if (source.space === 'hsb' && target === 'rgb') {
    const result = hsbToRgb(source);
    return result.status === 'converted'
      ? converted(result.color, HSB_RGB_TRANSFORM)
      : { status: 'rejected', issues: result.issues };
  }

  if (source.space === 'rgb' && target === 'lab') {
    const xyz = rgbToXyz(source);
    if (xyz.status !== 'converted') return { status: 'rejected', issues: xyz.issues };
    const result = xyzToLab(xyz.color);
    return result.status === 'converted'
      ? converted(result.color, SRGB_XYZ_LAB_TRANSFORM)
      : { status: 'rejected', issues: result.issues };
  }
  if (source.space === 'lab' && target === 'rgb') {
    const xyz = labToXyz(source);
    if (xyz.status !== 'converted') return { status: 'rejected', issues: xyz.issues };
    const result = xyzToRgb(xyz.color);
    if (result.status === 'out-of-gamut') {
      return {
        status: 'out-of-gamut',
        extended: result.extended,
        transform: LAB_XYZ_SRGB_TRANSFORM,
        issues: result.issues,
      };
    }
    return result.status === 'converted'
      ? converted(result.color, LAB_XYZ_SRGB_TRANSFORM)
      : { status: 'rejected', issues: result.issues };
  }
  if (source.space === 'rgb' && target === 'lch') {
    const xyz = rgbToXyz(source);
    if (xyz.status !== 'converted') return { status: 'rejected', issues: xyz.issues };
    const lab = xyzToLab(xyz.color);
    if (lab.status !== 'converted') return { status: 'rejected', issues: lab.issues };
    const result = labToLch(lab.color);
    return result.status === 'converted'
      ? converted(result.color, SRGB_XYZ_LAB_LCH_TRANSFORM)
      : { status: 'rejected', issues: result.issues };
  }
  if (source.space === 'lch' && target === 'rgb') {
    const lab = lchToLab(source);
    if (lab.status !== 'converted') return { status: 'rejected', issues: lab.issues };
    const xyz = labToXyz(lab.color);
    if (xyz.status !== 'converted') return { status: 'rejected', issues: xyz.issues };
    const result = xyzToRgb(xyz.color);
    if (result.status === 'out-of-gamut') {
      return {
        status: 'out-of-gamut',
        extended: result.extended,
        transform: LCH_LAB_XYZ_SRGB_TRANSFORM,
        issues: result.issues,
      };
    }
    return result.status === 'converted'
      ? converted(result.color, LCH_LAB_XYZ_SRGB_TRANSFORM)
      : { status: 'rejected', issues: result.issues };
  }
  if (source.space === 'lch' && target === 'hsb') {
    const result = lchToHsb(source);
    if (result.status === 'out-of-gamut') {
      return {
        status: 'out-of-gamut',
        extended: result.extended,
        transform: LCH_LAB_XYZ_SRGB_HSB_TRANSFORM,
        issues: result.issues,
      };
    }
    return result.status === 'converted'
      ? converted(result.color, LCH_LAB_XYZ_SRGB_HSB_TRANSFORM)
      : { status: 'rejected', issues: result.issues };
  }
  if (source.space === 'hsb' && target === 'lch') {
    const rgb = hsbToRgb(source);
    if (rgb.status !== 'converted') return { status: 'rejected', issues: rgb.issues };
    const xyz = rgbToXyz(rgb.color);
    if (xyz.status !== 'converted') return { status: 'rejected', issues: xyz.issues };
    const lab = xyzToLab(xyz.color);
    if (lab.status !== 'converted') return { status: 'rejected', issues: lab.issues };
    const result = labToLch(lab.color);
    return result.status === 'converted'
      ? converted(result.color, HSB_SRGB_XYZ_LAB_LCH_TRANSFORM)
      : { status: 'rejected', issues: result.issues };
  }
  if (source.space === 'xyz' && target === 'hsb') {
    const rgb = xyzToRgb(source);
    if (rgb.status === 'out-of-gamut') {
      return {
        status: 'out-of-gamut',
        extended: rgb.extended,
        transform: XYZ_SRGB_HSB_TRANSFORM,
        issues: rgb.issues,
      };
    }
    if (rgb.status !== 'converted') return { status: 'rejected', issues: rgb.issues };
    const result = rgbToHsb(rgb.color);
    return result.status === 'converted'
      ? converted(result.color, XYZ_SRGB_HSB_TRANSFORM)
      : { status: 'rejected', issues: result.issues };
  }
  if (source.space === 'hsb' && target === 'xyz') {
    const rgb = hsbToRgb(source);
    if (rgb.status !== 'converted') return { status: 'rejected', issues: rgb.issues };
    const result = rgbToXyz(rgb.color);
    return result.status === 'converted'
      ? converted(result.color, HSB_SRGB_XYZ_TRANSFORM)
      : { status: 'rejected', issues: result.issues };
  }

  return rejected(
    createIssue('color.unsupported_target', 'Unsupported conversion pair.', {
      offendingValue: { source: source.space, target },
      expected: 'identity, device rgb<->cmyk, and the declared sRGB/D65 and HSB paths',
      parameter: 'target',
    }),
  );
}
