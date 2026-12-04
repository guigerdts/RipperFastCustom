/**
 * CIELCh(ab) conversions. Hue is expressed in degrees in `[0,360)`, which is
 * a DIFFERENT convention from HSB hue; the two are never mixed or substituted.
 *
 * A chroma at or below the achromatic threshold has no defined hue and is
 * represented as `h: null`. Converting that value back to Lab yields a=b=0.
 */
import { asRecord, isFiniteNumber } from '../../_shared/numeric/guards';
import type { LabColor, LchColor } from '../contracts/color';
import { createIssue, toJsonValue, type Issue } from '../contracts/issue';
import { parseLab } from './lab';

export const LCH_ACHROMATIC_THRESHOLD = 1e-6;

export type LchConversionResult =
  | { readonly status: 'converted'; readonly color: LchColor; readonly issues: readonly Issue[] }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };

export type LchToLabResult =
  | { readonly status: 'converted'; readonly color: LabColor; readonly issues: readonly Issue[] }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };

/** Wraps any finite angle into `[0,360)`. */
export function normalizeHue(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

function nonFinite(channel: string, value: unknown): Issue {
  return createIssue('color.non_finite_channel', `Channel "${channel}" must be a finite number.`, {
    offendingValue: toJsonValue(value),
    expected: 'a finite number',
    parameter: channel,
  });
}

/** CIELAB to LCH. Null hue is used exactly when chroma is achromatic. */
export function labToLch(input: unknown): LchConversionResult {
  const parsed = parseLab(input);
  if (!parsed.ok) return { status: 'rejected', issues: parsed.issues };

  const { l, a, b } = parsed.value;
  const c = Math.hypot(a, b);
  const h = c <= LCH_ACHROMATIC_THRESHOLD ? null : normalizeHue((Math.atan2(b, a) * 180) / Math.PI);
  return { status: 'converted', color: { space: 'lch', l, c, h }, issues: [] };
}

/** LCH to CIELAB. A null hue always produces a=b=0. */
export function lchToLab(input: unknown): LchToLabResult {
  const record = asRecord(input);
  if (record?.space !== 'lch') {
    return {
      status: 'rejected',
      issues: [
        createIssue('color.unknown_space', 'Unknown color space.', {
          offendingValue: toJsonValue(record?.space),
          expected: 'lch',
          parameter: 'space',
        }),
      ],
    };
  }

  const issues: Issue[] = [];
  for (const channel of ['l', 'c'] as const) {
    const value = record[channel];
    if (!isFiniteNumber(value)) issues.push(nonFinite(channel, value));
  }
  const hue = record.h;
  if (hue !== null && !isFiniteNumber(hue)) issues.push(nonFinite('h', hue));
  if (isFiniteNumber(record.c) && record.c < 0) {
    issues.push(
      createIssue('color.channel_out_of_range', 'Chroma must not be negative.', {
        offendingValue: record.c,
        expected: '>= 0',
        parameter: 'c',
      }),
    );
  }
  if (issues.length > 0) return { status: 'rejected', issues };

  const l = record.l as number;
  const c = record.c as number;
  if (hue === null) {
    return { status: 'converted', color: { space: 'lab', l, a: 0, b: 0 }, issues: [] };
  }

  const radians = (normalizeHue(hue as number) * Math.PI) / 180;
  return {
    status: 'converted',
    color: { space: 'lab', l, a: c * Math.cos(radians), b: c * Math.sin(radians) },
    issues: [],
  };
}
