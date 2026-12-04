/**
 * Per-band monochrome mixing (E1).
 *
 * Device-space algebra only: no Rec.709 luma, no transfer curve and no ICC.
 * Out-of-range results use `ExtendedRgbColor`, i.e. ENCODED device values on
 * the same code scale as the input. They are never clipped and never confused
 * with the linear `ExtendedLinearRgb` produced by XYZ→RGB.
 */
import { asRecord, isFiniteNumber } from '../../_shared/numeric/guards';
import type { ExtendedRgbColor, RgbColor } from '../contracts/color';
import { createIssue, toJsonValue, type Issue } from '../contracts/issue';
import { validateColorValue } from '../validation';

export interface MonoWeights {
  readonly red: number;
  readonly yellow: number;
  readonly green: number;
  readonly cyan: number;
  readonly blue: number;
  readonly magenta: number;
  readonly constant: number;
}

export type MonoResult =
  | { readonly status: 'converted'; readonly color: RgbColor; readonly issues: readonly Issue[] }
  | {
      readonly status: 'out-of-gamut';
      readonly extended: ExtendedRgbColor;
      readonly issues: readonly Issue[];
    }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };

const NEUTRAL_TOLERANCE = 1e-12;
const BANDS = ['red', 'yellow', 'green', 'cyan', 'blue', 'magenta'] as const;

function extendedNeutral(value: number): ExtendedRgbColor {
  return {
    space: 'rgb-extended',
    r: value,
    g: value,
    b: value,
    overflow: ['r', 'g', 'b'],
    gamut: 'out',
  };
}

/** Converts a valid RGB value into a neutral RGB value using declared band weights. */
export function toMonochrome(input: unknown, weightsInput: unknown): MonoResult {
  const record = asRecord(input);
  if (record?.space !== 'rgb') {
    return {
      status: 'rejected',
      issues: [
        createIssue('color.unknown_space', 'Unknown color space.', {
          offendingValue: toJsonValue(record?.space),
          expected: 'rgb',
          parameter: 'space',
        }),
      ],
    };
  }
  const inputIssues = validateColorValue(record);
  if (inputIssues.length > 0) return { status: 'rejected', issues: inputIssues };

  const declared = asRecord(weightsInput);
  if (declared === undefined) {
    return {
      status: 'rejected',
      issues: [createIssue('color.invalid_value', 'Mono weights must be an object.')],
    };
  }

  const issues: Issue[] = [];
  for (const band of BANDS) {
    const value = declared[band];
    if (!isFiniteNumber(value)) {
      issues.push(
        createIssue('color.non_finite_channel', `Weight "${band}" must be a finite number.`, {
          offendingValue: toJsonValue(value),
          expected: 'a finite number >= 0',
          parameter: `weights.${band}`,
        }),
      );
    } else if (value < 0) {
      issues.push(
        createIssue('color.channel_out_of_range', `Weight "${band}" must not be negative.`, {
          offendingValue: value,
          expected: '>= 0',
          parameter: `weights.${band}`,
        }),
      );
    }
  }
  const constant = declared.constant;
  if (!isFiniteNumber(constant)) {
    issues.push(
      createIssue('color.non_finite_channel', 'Constant must be a finite number.', {
        offendingValue: toJsonValue(constant),
        expected: 'a finite number in [-1, 1]',
        parameter: 'weights.constant',
      }),
    );
  } else if (constant < -1 || constant > 1) {
    issues.push(
      createIssue('color.channel_out_of_range', 'Constant must be in [-1, 1].', {
        offendingValue: constant,
        expected: '[-1, 1]',
        parameter: 'weights.constant',
      }),
    );
  }
  if (issues.length > 0) return { status: 'rejected', issues };

  const red = declared.red as number;
  const yellow = declared.yellow as number;
  const green = declared.green as number;
  const cyan = declared.cyan as number;
  const blue = declared.blue as number;
  const magenta = declared.magenta as number;
  const offset = constant as number;

  const aR = red + yellow + magenta;
  const aG = yellow + green + cyan;
  const aB = cyan + blue + magenta;
  const total = aR + aG + aB;
  if (total === 0) {
    return {
      status: 'rejected',
      issues: [
        createIssue('color.mono_weights_invalid', 'Mono band weights must have a positive total.', {
          offendingValue: { aR, aG, aB },
          expected: 'total > 0',
          parameter: 'weights',
        }),
      ],
    };
  }

  const source = record as unknown as RgbColor;
  const sameWeights = BANDS.every((band) => declared[band] === red);
  const neutralInput =
    Math.abs(source.r - source.g) <= NEUTRAL_TOLERANCE &&
    Math.abs(source.g - source.b) <= NEUTRAL_TOLERANCE;
  if (sameWeights && offset === 0 && neutralInput) {
    return { status: 'converted', color: { ...source }, issues: [] };
  }

  const value = (aR * source.r + aG * source.g + aB * source.b) / total + offset;
  if (value < 0 || value > 1) {
    return {
      status: 'out-of-gamut',
      extended: extendedNeutral(value),
      issues: [
        createIssue('color.gamut_exceeded', 'Monochrome value is outside [0, 1].', {
          offendingValue: value,
          expected: '[0, 1]',
          parameter: 'weights',
        }),
      ],
    };
  }

  return {
    status: 'converted',
    color: { space: 'rgb', r: value, g: value, b: value },
    issues: [],
  };
}
