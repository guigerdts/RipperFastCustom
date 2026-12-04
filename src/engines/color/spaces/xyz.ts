/**
 * RGB <-> CIE XYZ conversions for the fixed sRGB/D65 working space.
 *
 * The matrices and transfer functions are never redefined here: I2.1's frozen
 * constants and sRGB functions are the only source. No gamut value is clipped
 * away. Out-of-gamut results carry `ExtendedLinearRgb`: LINEAR sRGB values
 * produced by the matrix, not encoded device values. Encoding a negative base
 * is undefined, so encoding is applied only when the result is representable.
 */
import { asRecord, isFiniteNumber } from '../../_shared/numeric/guards';
import type { ExtendedLinearRgb, RgbColor, XyzColor } from '../contracts/color';
import { createIssue, toJsonValue, type Issue } from '../contracts/issue';
import { validateColorValue } from '../validation';
import { RGB_TO_XYZ_D65, XYZ_TO_RGB_D65 } from './constants';
import { srgbDecode, srgbEncode } from './srgb';

/** Absorbs floating-point noise at the boundary only, never real overflow. */
const GAMUT_EPSILON = 1e-6;

/**
 * Explicit tolerance for the RGB -> XYZ -> RGB round trip.
 *
 * The frozen I2.1 matrices have seven decimal places. The measured worst case
 * is pure red returning a green component with an absolute error of
 * 1.703028e-6. The matrices are deliberately NOT changed to make this smaller;
 * this constant records the precision the published literals actually provide.
 */
export const RGB_XYZ_ROUND_TRIP_TOLERANCE = 2e-6;

type RgbChannel = 'r' | 'g' | 'b';

export type RgbToXyzResult =
  | { readonly status: 'converted'; readonly color: XyzColor; readonly issues: readonly Issue[] }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };

export type XyzToRgbResult =
  | { readonly status: 'converted'; readonly color: RgbColor; readonly issues: readonly Issue[] }
  | {
      readonly status: 'out-of-gamut';
      readonly extended: ExtendedLinearRgb;
      readonly issues: readonly Issue[];
    }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };

function at(matrix: readonly (readonly number[])[], row: number, column: number): number {
  const value = matrix[row]?.[column];
  if (value === undefined) throw new Error('matrix entry missing');
  return value;
}

function unknownSpace(space: unknown, expected: string): Issue {
  return createIssue('color.unknown_space', 'Unknown color space.', {
    offendingValue: toJsonValue(space),
    expected,
    parameter: 'space',
  });
}

/** sRGB RGB to XYZ (D65, Y=1). Rejects invalid input with the existing diagnostics. */
export function rgbToXyz(input: unknown): RgbToXyzResult {
  const record = asRecord(input);
  if (record?.space !== 'rgb') {
    return { status: 'rejected', issues: [unknownSpace(record?.space, 'rgb')] };
  }

  const issues = validateColorValue(record);
  if (issues.length > 0) return { status: 'rejected', issues };

  const source = record as unknown as RgbColor;
  const r = srgbDecode(source.r);
  const g = srgbDecode(source.g);
  const b = srgbDecode(source.b);

  return {
    status: 'converted',
    color: {
      space: 'xyz',
      x: at(RGB_TO_XYZ_D65, 0, 0) * r + at(RGB_TO_XYZ_D65, 0, 1) * g + at(RGB_TO_XYZ_D65, 0, 2) * b,
      y: at(RGB_TO_XYZ_D65, 1, 0) * r + at(RGB_TO_XYZ_D65, 1, 1) * g + at(RGB_TO_XYZ_D65, 1, 2) * b,
      z: at(RGB_TO_XYZ_D65, 2, 0) * r + at(RGB_TO_XYZ_D65, 2, 1) * g + at(RGB_TO_XYZ_D65, 2, 2) * b,
    },
    issues: [],
  };
}

export type ParsedXyz =
  | { readonly ok: true; readonly value: XyzColor }
  | { readonly ok: false; readonly issues: readonly Issue[] };

/** Validates finite XYZ. Negative components are valid and are not rejected. */
export function parseXyz(input: unknown): ParsedXyz {
  const record = asRecord(input);
  if (record?.space !== 'xyz') {
    return { ok: false, issues: [unknownSpace(record?.space, 'xyz')] };
  }

  const validationIssues: Issue[] = [];
  for (const channel of ['x', 'y', 'z'] as const) {
    const value = record[channel];
    if (!isFiniteNumber(value)) {
      validationIssues.push(
        createIssue('color.non_finite_channel', `Channel "${channel}" must be a finite number.`, {
          offendingValue: toJsonValue(value),
          expected: 'a finite number',
          parameter: channel,
        }),
      );
    }
  }
  if (validationIssues.length > 0) return { ok: false, issues: validationIssues };
  return { ok: true, value: record as unknown as XyzColor };
}

/** XYZ (D65, Y=1) to sRGB RGB. Negative XYZ is valid input, not an error. */
export function xyzToRgb(input: unknown): XyzToRgbResult {
  const parsed = parseXyz(input);
  if (!parsed.ok) return { status: 'rejected', issues: parsed.issues };
  const source = parsed.value;

  const linear: Readonly<Record<RgbChannel, number>> = {
    r:
      at(XYZ_TO_RGB_D65, 0, 0) * source.x +
      at(XYZ_TO_RGB_D65, 0, 1) * source.y +
      at(XYZ_TO_RGB_D65, 0, 2) * source.z,
    g:
      at(XYZ_TO_RGB_D65, 1, 0) * source.x +
      at(XYZ_TO_RGB_D65, 1, 1) * source.y +
      at(XYZ_TO_RGB_D65, 1, 2) * source.z,
    b:
      at(XYZ_TO_RGB_D65, 2, 0) * source.x +
      at(XYZ_TO_RGB_D65, 2, 1) * source.y +
      at(XYZ_TO_RGB_D65, 2, 2) * source.z,
  };

  const overflow: RgbChannel[] = [];
  for (const channel of ['r', 'g', 'b'] as const) {
    const value = linear[channel];
    if (value < -GAMUT_EPSILON || value > 1 + GAMUT_EPSILON) overflow.push(channel);
  }

  if (overflow.length > 0) {
    const issues = overflow.map((channel) =>
      createIssue('color.gamut_exceeded', `Component "${channel}" is outside the sRGB gamut.`, {
        offendingValue: linear[channel],
        expected: '[0, 1]',
        channel,
        parameter: channel,
      }),
    );
    const extended: ExtendedLinearRgb = {
      space: 'rgb-linear-extended',
      r: linear.r,
      g: linear.g,
      b: linear.b,
      overflow,
      gamut: 'out',
    };
    return { status: 'out-of-gamut', extended, issues };
  }

  const issues: Issue[] = [];
  const normalizeBoundary = (value: number, channel: RgbChannel): number => {
    if (value >= 0 && value <= 1) return value;
    const adjusted = value < 0 ? 0 : 1;
    issues.push(
      createIssue(
        'color.gamut_boundary_normalized',
        `Component "${channel}" was normalized from floating-point noise at the gamut boundary.`,
        {
          offendingValue: value,
          expected: '[0, 1]',
          channel,
          parameter: channel,
          details: { raw: value, normalized: adjusted },
        },
      ),
    );
    return adjusted;
  };

  return {
    status: 'converted',
    color: {
      space: 'rgb',
      r: srgbEncode(normalizeBoundary(linear.r, 'r')),
      g: srgbEncode(normalizeBoundary(linear.g, 'g')),
      b: srgbEncode(normalizeBoundary(linear.b, 'b')),
    },
    issues,
  };
}
