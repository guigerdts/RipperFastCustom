/**
 * Device-space HSB conversions and the approved LCH→HSB path.
 *
 * HSB hue is a DEVICE convention (red 0°, green 120°, blue 240°) and is never
 * substituted for LCH hue. `lchToHsb` uses only the colorimetric path
 * LCH→Lab→XYZ→RGB→HSB; an out-of-gamut RGB is returned as a discriminated
 * result carrying the raw LINEAR extended carrier, never as a clipped HSB.
 */
import { asRecord, isFiniteNumber, isNormalizedValue } from '../../_shared/numeric/guards';
import type { ExtendedLinearRgb, HsbColor, RgbColor } from '../contracts/color';
import { createIssue, toJsonValue, type Issue } from '../contracts/issue';
import { validateColorValue } from '../validation';
import { labToXyz } from './lab';
import { LCH_ACHROMATIC_THRESHOLD, lchToLab } from './lch';
import { xyzToRgb } from './xyz';

/** Explicit tolerance for the RGB→HSB→RGB round trip. */
export const RGB_HSB_ROUND_TRIP_TOLERANCE = 1e-12;

export type RgbToHsbResult =
  | { readonly status: 'converted'; readonly color: HsbColor; readonly issues: readonly Issue[] }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };

export type HsbToRgbResult =
  | { readonly status: 'converted'; readonly color: RgbColor; readonly issues: readonly Issue[] }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };

export type LchToHsbResult =
  | { readonly status: 'converted'; readonly color: HsbColor; readonly issues: readonly Issue[] }
  | {
      readonly status: 'out-of-gamut';
      readonly extended: ExtendedLinearRgb;
      readonly issues: readonly Issue[];
    }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };

/** HSB-specific hue wrapping. Not shared with the LCH hue convention. */
function wrapHue(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

function unknownSpace(space: unknown, expected: string): Issue {
  return createIssue('color.unknown_space', 'Unknown color space.', {
    offendingValue: toJsonValue(space),
    expected,
    parameter: 'space',
  });
}

function nonFinite(channel: string, value: unknown): Issue {
  return createIssue('color.non_finite_channel', `Channel "${channel}" must be a finite number.`, {
    offendingValue: toJsonValue(value),
    expected: 'a finite number',
    parameter: channel,
  });
}

/** Normalized sRGB RGB to device HSB. */
export function rgbToHsb(input: unknown): RgbToHsbResult {
  const record = asRecord(input);
  if (record?.space !== 'rgb') {
    return { status: 'rejected', issues: [unknownSpace(record?.space, 'rgb')] };
  }
  const validationIssues = validateColorValue(record);
  if (validationIssues.length > 0) return { status: 'rejected', issues: validationIssues };

  const { r, g, b: blue } = record as unknown as RgbColor;
  const maximum = Math.max(r, g, blue);
  const minimum = Math.min(r, g, blue);
  const delta = maximum - minimum;
  const brightness = maximum;
  const saturation = maximum === 0 ? 0 : delta / maximum;

  let hue = 0;
  if (delta !== 0) {
    if (maximum === r) hue = 60 * (((g - blue) / delta) % 6);
    else if (maximum === g) hue = 60 * ((blue - r) / delta + 2);
    else hue = 60 * ((r - g) / delta + 4);
  }

  return {
    status: 'converted',
    color: { space: 'hsb', h: wrapHue(hue), s: saturation, b: brightness },
    issues: [],
  };
}

/** Device HSB to normalized sRGB RGB. Out-of-range inputs are rejected, never clamped. */
export function hsbToRgb(input: unknown): HsbToRgbResult {
  const record = asRecord(input);
  if (record?.space !== 'hsb') {
    return { status: 'rejected', issues: [unknownSpace(record?.space, 'hsb')] };
  }

  const issues: Issue[] = [];
  if (!isFiniteNumber(record.h)) issues.push(nonFinite('h', record.h));
  if (!isNormalizedValue(record.s)) {
    issues.push(
      createIssue('color.channel_out_of_range', 'Saturation must be in [0, 1].', {
        offendingValue: toJsonValue(record.s),
        expected: 'a finite number in [0, 1]',
        parameter: 's',
      }),
    );
  }
  if (!isNormalizedValue(record.b)) {
    issues.push(
      createIssue('color.channel_out_of_range', 'Brightness must be in [0, 1].', {
        offendingValue: toJsonValue(record.b),
        expected: 'a finite number in [0, 1]',
        parameter: 'b',
      }),
    );
  }
  if (issues.length > 0) return { status: 'rejected', issues };

  const hue = wrapHue(record.h as number);
  const saturation = record.s as number;
  const brightness = record.b as number;
  const chroma = brightness * saturation;
  const second = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const offset = brightness - chroma;
  const sector = Math.floor(hue / 60) % 6;

  const sectors: ReadonlyArray<readonly [number, number, number]> = [
    [chroma, second, 0],
    [second, chroma, 0],
    [0, chroma, second],
    [0, second, chroma],
    [second, 0, chroma],
    [chroma, 0, second],
  ];
  const [red, green, blue] = sectors[sector] ?? [0, 0, 0];

  return {
    status: 'converted',
    color: { space: 'rgb', r: red + offset, g: green + offset, b: blue + offset },
    issues: [],
  };
}

/** LCH→Lab→XYZ→RGB→HSB. An unrepresentable color keeps its extended form. */
export function lchToHsb(input: unknown): LchToHsbResult {
  const toLab = lchToLab(input);
  if (toLab.status !== 'converted') return { status: 'rejected', issues: toLab.issues };

  const toXyz = labToXyz(toLab.color);
  if (toXyz.status !== 'converted') return { status: 'rejected', issues: toXyz.issues };

  const toRgb = xyzToRgb(toXyz.color);
  if (toRgb.status === 'rejected') return { status: 'rejected', issues: toRgb.issues };
  if (toRgb.status === 'out-of-gamut') {
    return { status: 'out-of-gamut', extended: toRgb.extended, issues: toRgb.issues };
  }

  const { r, g, b } = toRgb.color;
  const declared = asRecord(input);
  const sourceChroma = declared?.c;
  // Only a source that LCH itself declares achromatic may be collapsed.
  // A small but real chroma must keep its HSB saturation and hue.
  const sourceAchromatic = isFiniteNumber(sourceChroma) && sourceChroma <= LCH_ACHROMATIC_THRESHOLD;
  const rgbInput: RgbColor = sourceAchromatic
    ? { space: 'rgb', r: Math.max(r, g, b), g: Math.max(r, g, b), b: Math.max(r, g, b) }
    : toRgb.color;

  const toHsb = rgbToHsb(rgbInput);
  if (toHsb.status !== 'converted') return { status: 'rejected', issues: toHsb.issues };
  return { status: 'converted', color: toHsb.color, issues: [...toRgb.issues, ...toHsb.issues] };
}
