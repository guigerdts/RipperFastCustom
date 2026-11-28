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

import { COLOR_SPACES, DEVICE_RGB_CMYK_TRANSFORM, IDENTITY_TRANSFORM } from './contracts/color';
import type {
  CmykColor,
  ColorConversionRequest,
  ColorConversionResult,
  ColorSpace,
  ColorTransform,
  ColorValue,
  RgbColor,
} from './contracts/color';
import { createIssue, toJsonValue } from './contracts/issue';
import type { Issue } from './contracts/issue';
import { asRecord, isFiniteNumber, isNonEmptyString, isNormalizedValue } from './validation';

const RGB_CHANNELS = ['r', 'g', 'b'] as const;
const CMYK_CHANNELS = ['c', 'm', 'y', 'k'] as const;

function isColorSpace(value: unknown): value is ColorSpace {
  return typeof value === 'string' && (COLOR_SPACES as readonly string[]).includes(value);
}

function validateNormalizedChannels(
  record: Record<string, unknown>,
  channels: readonly string[],
): Issue[] {
  const issues: Issue[] = [];
  for (const channel of channels) {
    const value = record[channel];
    if (!isFiniteNumber(value)) {
      issues.push(
        createIssue('color.non_finite_channel', `Channel "${channel}" must be a finite number.`, {
          offendingValue: toJsonValue(value),
          expected: 'a finite number in [0, 1]',
          parameter: channel,
        }),
      );
    } else if (!isNormalizedValue(value)) {
      issues.push(
        createIssue('color.channel_out_of_range', `Channel "${channel}" is outside [0, 1].`, {
          offendingValue: value,
          expected: 'a finite number in [0, 1]',
          parameter: channel,
        }),
      );
    }
  }
  return issues;
}

function validateSpot(record: Record<string, unknown>): Issue[] {
  const issues: Issue[] = [];
  if (!isNonEmptyString(record.inkName)) {
    issues.push(
      createIssue('color.spot_identity_missing', 'A spot color requires a non-empty ink name.', {
        offendingValue: toJsonValue(record.inkName),
        expected: 'a non-empty ink name',
        parameter: 'inkName',
      }),
    );
  }
  if (!isNormalizedValue(record.tint)) {
    issues.push(
      createIssue('color.spot_tint_invalid', 'A spot tint must be a finite number in [0, 1].', {
        offendingValue: toJsonValue(record.tint),
        expected: 'a finite number in [0, 1]',
        parameter: 'tint',
      }),
    );
  }
  return issues;
}

/**
 * Validates any value as a color. Returns every structural, finiteness and
 * range diagnostic it finds; an empty list means the value is a `ColorValue`.
 */
export function validateColorValue(value: unknown): Issue[] {
  const record = asRecord(value);
  if (record === undefined) {
    return [
      createIssue('color.invalid_value', 'A color value must be an object.', {
        offendingValue: toJsonValue(value),
        expected: 'an RGB, CMYK or spot color object',
      }),
    ];
  }

  if (record.space === 'rgb') return validateNormalizedChannels(record, RGB_CHANNELS);
  if (record.space === 'cmyk') return validateNormalizedChannels(record, CMYK_CHANNELS);
  if (record.space === 'spot') return validateSpot(record);

  return [
    createIssue('color.unknown_space', 'Unknown color space.', {
      offendingValue: toJsonValue(record.space),
      expected: COLOR_SPACES.join(' | '),
      parameter: 'space',
    }),
  ];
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
 * - RGB <-> CMYK applies the documented device conversion;
 * - any cross-space request involving a spot ink is rejected, never guessed.
 *
 * Invalid inputs are rejected before any arithmetic runs.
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

  return rejected(
    createIssue('color.unsupported_target', 'Unsupported conversion pair.', {
      offendingValue: { source: source.space, target },
      expected: 'identity, rgb -> cmyk or cmyk -> rgb',
      parameter: 'target',
    }),
  );
}
