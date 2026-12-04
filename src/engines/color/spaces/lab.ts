/**
 * CIELAB conversions for the fixed D65/CIE 1931 2° working space.
 *
 * `f(t)` is piecewise exactly as defined: the cube-root branch for `t > ε`
 * and the linear branch for every `t <= ε`, INCLUDING negative values. Finite
 * negative XYZ is therefore valid input; there is no gamut policy here and no
 * `color.tristimulus_negative` diagnostic.
 */
import { asRecord, isFiniteNumber } from '../../_shared/numeric/guards';
import type { LabColor, XyzColor } from '../contracts/color';
import { createIssue, toJsonValue, type Issue } from '../contracts/issue';
import { CIELAB_EPSILON, CIELAB_KAPPA, D65_X, D65_Y, D65_Z } from './constants';
import { parseXyz } from './xyz';

export type ParsedLab =
  | { readonly ok: true; readonly value: LabColor }
  | { readonly ok: false; readonly issues: readonly Issue[] };

export type LabConversionResult =
  | { readonly status: 'converted'; readonly color: LabColor; readonly issues: readonly Issue[] }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };

export type LabToXyzResult =
  | { readonly status: 'converted'; readonly color: XyzColor; readonly issues: readonly Issue[] }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };

function nonFinite(channel: string, value: unknown): Issue {
  return createIssue('color.non_finite_channel', `Channel "${channel}" must be a finite number.`, {
    offendingValue: toJsonValue(value),
    expected: 'a finite number',
    parameter: channel,
  });
}

/** Validates a Lab value. No range or gamut restriction is applied. */
export function parseLab(input: unknown): ParsedLab {
  const record = asRecord(input);
  if (record?.space !== 'lab') {
    return {
      ok: false,
      issues: [
        createIssue('color.unknown_space', 'Unknown color space.', {
          offendingValue: toJsonValue(record?.space),
          expected: 'lab',
          parameter: 'space',
        }),
      ],
    };
  }

  const issues: Issue[] = [];
  for (const channel of ['l', 'a', 'b'] as const) {
    const value = record[channel];
    if (!isFiniteNumber(value)) issues.push(nonFinite(channel, value));
  }
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: record as unknown as LabColor };
}

/** Piecewise CIELAB transfer: cube root above epsilon, linear at and below it. */
function f(t: number): number {
  return t > CIELAB_EPSILON ? Math.cbrt(t) : (CIELAB_KAPPA * t + 16) / 116;
}

/** Exact inverse of `f`, using the same threshold expressed on the result axis. */
function inverseF(q: number): number {
  return q > Math.cbrt(CIELAB_EPSILON) ? q * q * q : (116 * q - 16) / CIELAB_KAPPA;
}

/** XYZ (D65, Y=1) to CIELAB. Finite negative XYZ is accepted. */
export function xyzToLab(input: unknown): LabConversionResult {
  const parsed = parseXyz(input);
  if (!parsed.ok) return { status: 'rejected', issues: parsed.issues };

  const { x, y, z } = parsed.value;
  const fx = f(x / D65_X);
  const fy = f(y / D65_Y);
  const fz = f(z / D65_Z);

  return {
    status: 'converted',
    color: { space: 'lab', l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) },
    issues: [],
  };
}

/** CIELAB to XYZ (D65, Y=1). No gamut restriction is applied. */
export function labToXyz(input: unknown): LabToXyzResult {
  const parsed = parseLab(input);
  if (!parsed.ok) return { status: 'rejected', issues: parsed.issues };

  const { l, a, b } = parsed.value;
  const fy = (l + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;

  return {
    status: 'converted',
    color: {
      space: 'xyz',
      x: D65_X * inverseF(fx),
      y: D65_Y * inverseF(fy),
      z: D65_Z * inverseF(fz),
    },
    issues: [],
  };
}
