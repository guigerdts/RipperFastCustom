/**
 * Colour balance operations: grey-world, white-point and manual.
 *
 * Device-space algebra only, with the approved application order: derive
 * parameters, fold temperature/tint into gains, compute c1, fail closed before
 * gamma when c1 is negative, apply gamma, then fail closed if any channel
 * exceeds 1. Out-of-gamut uses `ExtendedRgbColor`: ENCODED device values on
 * the input code scale, distinct from the linear `ExtendedLinearRgb` produced
 * by XYZ→RGB. No clipping, no implicit gamut policy and no ICC.
 */
import { asRecord, isFiniteNumber } from '../../_shared/numeric/guards';
import type { ExtendedRgbColor, RgbColor } from '../contracts/color';
import { createIssue, toJsonValue, type Issue } from '../contracts/issue';
import { validateColorValue } from '../validation';

export interface GreyWorldBalance {
  readonly mode: 'grey-world';
  readonly sourceWhite: RgbColor;
  readonly targetGrey: number;
}

export interface WhitePointBalance {
  readonly mode: 'white-point';
  readonly sourceBlack: RgbColor;
  readonly sourceWhite: RgbColor;
  readonly targetBlack: RgbColor;
  readonly targetWhite: RgbColor;
}

export interface ManualBalance {
  readonly mode: 'manual';
  readonly gain: readonly [number, number, number];
  readonly offset: readonly [number, number, number];
  readonly gamma: readonly [number, number, number];
  readonly temperature: number;
  readonly tint: number;
}

export type BalanceParams = GreyWorldBalance | WhitePointBalance | ManualBalance;

export type BalanceResult =
  | { readonly status: 'converted'; readonly color: RgbColor; readonly issues: readonly Issue[] }
  | {
      readonly status: 'out-of-gamut';
      readonly extended: ExtendedRgbColor;
      readonly issues: readonly Issue[];
    }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };

const CHANNELS = ['r', 'g', 'b'] as const;
const NO_OP_TOLERANCE = 1e-12;

type Triple = readonly [number, number, number];

function issue(
  code: 'color.invalid_value' | 'color.non_finite_channel' | 'color.channel_out_of_range',
  message: string,
  parameter: string,
  value: unknown,
): Issue {
  return createIssue(code, message, {
    offendingValue: toJsonValue(value),
    expected: 'a finite device value',
    parameter,
  });
}

function parseRgb(
  value: unknown,
  name: string,
): { ok: true; color: RgbColor } | { ok: false; issues: readonly Issue[] } {
  const record = asRecord(value);
  if (record?.space !== 'rgb') {
    return {
      ok: false,
      issues: [
        createIssue('color.unknown_space', 'Unknown color space.', {
          offendingValue: toJsonValue(record?.space),
          expected: 'rgb',
          parameter: name,
        }),
      ],
    };
  }
  const issues = validateColorValue(record);
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, color: record as unknown as RgbColor };
}

function readTriple(value: unknown, name: string, issues: Issue[]): Triple | null {
  if (!Array.isArray(value) || value.length !== 3) {
    issues.push(issue('color.invalid_value', `${name} must have three components.`, name, value));
    return null;
  }
  for (let index = 0; index < 3; index += 1) {
    if (!isFiniteNumber(value[index])) {
      issues.push(
        issue(
          'color.non_finite_channel',
          `${name} has a non-finite component.`,
          `${name}.${CHANNELS[index]}`,
          value[index],
        ),
      );
    }
  }
  return issues.length > 0 ? null : (value as unknown as Triple);
}

function outOfGamut(values: Triple, overflow: readonly ('r' | 'g' | 'b')[]): BalanceResult {
  const extended: ExtendedRgbColor = {
    space: 'rgb-extended',
    r: values[0],
    g: values[1],
    b: values[2],
    overflow,
    gamut: 'out',
  };
  return {
    status: 'out-of-gamut',
    extended,
    issues: [
      createIssue('color.gamut_exceeded', 'Balanced colour is outside [0, 1].', {
        offendingValue: { r: values[0], g: values[1], b: values[2] },
        expected: '[0, 1]',
        parameter: 'balance',
      }),
    ],
  };
}

/** Balances a valid RGB value using an explicitly declared mode and parameters. */
export function balanceColor(input: unknown, params: unknown): BalanceResult {
  const parsedInput = parseRgb(input, 'source');
  if (!parsedInput.ok) return { status: 'rejected', issues: parsedInput.issues };
  const source = parsedInput.color;

  const declared = asRecord(params);
  if (declared === undefined) {
    return {
      status: 'rejected',
      issues: [createIssue('color.invalid_value', 'Balance parameters must be an object.')],
    };
  }

  let gain: Triple;
  let offset: Triple = [0, 0, 0];
  let gamma: Triple = [1, 1, 1];
  let temperature = 0;
  let tint = 0;

  if (declared.mode === 'grey-world') {
    const white = parseRgb(declared.sourceWhite, 'sourceWhite');
    if (!white.ok) return { status: 'rejected', issues: white.issues };
    const target = declared.targetGrey;
    if (!isFiniteNumber(target) || target <= 0 || target > 1) {
      return {
        status: 'rejected',
        issues: [
          issue(
            'color.channel_out_of_range',
            'targetGrey must be in (0, 1].',
            'targetGrey',
            target,
          ),
        ],
      };
    }
    const zero = CHANNELS.find((channel) => white.color[channel] === 0);
    if (zero !== undefined) {
      return {
        status: 'rejected',
        issues: [
          issue('color.invalid_value', 'sourceWhite has a zero channel.', `sourceWhite.${zero}`, 0),
        ],
      };
    }
    gain = [target / white.color.r, target / white.color.g, target / white.color.b];
  } else if (declared.mode === 'white-point') {
    const black = parseRgb(declared.sourceBlack, 'sourceBlack');
    const white = parseRgb(declared.sourceWhite, 'sourceWhite');
    const targetBlack = parseRgb(declared.targetBlack, 'targetBlack');
    const targetWhite = parseRgb(declared.targetWhite, 'targetWhite');
    if (!black.ok || !white.ok || !targetBlack.ok || !targetWhite.ok) {
      return {
        status: 'rejected',
        issues: [
          ...(!black.ok ? black.issues : []),
          ...(!white.ok ? white.issues : []),
          ...(!targetBlack.ok ? targetBlack.issues : []),
          ...(!targetWhite.ok ? targetWhite.issues : []),
        ],
      };
    }
    const bad = CHANNELS.find((channel) => white.color[channel] <= black.color[channel]);
    if (bad !== undefined) {
      return {
        status: 'rejected',
        issues: [
          issue(
            'color.invalid_value',
            'sourceWhite must be greater than sourceBlack on every channel.',
            `sourceWhite.${bad}`,
            white.color[bad],
          ),
        ],
      };
    }
    gain = [0, 1, 2].map((index) => {
      const channel = CHANNELS[index] ?? 'r';
      const span = white.color[channel] - black.color[channel];
      return (targetWhite.color[channel] - targetBlack.color[channel]) / span;
    }) as unknown as Triple;
    offset = [0, 1, 2].map((index) => {
      const channel = CHANNELS[index] ?? 'r';
      return targetBlack.color[channel] - (gain[index] ?? 0) * black.color[channel];
    }) as unknown as Triple;
  } else if (declared.mode === 'manual') {
    const issues: Issue[] = [];
    const manualGain = readTriple(declared.gain, 'gain', issues);
    const manualOffset = readTriple(declared.offset, 'offset', issues);
    const manualGamma = readTriple(declared.gamma, 'gamma', issues);

    for (let index = 0; index < 3; index += 1) {
      const name = CHANNELS[index] ?? 'r';
      const g = manualGain?.[index];
      if (isFiniteNumber(g) && g <= 0) {
        issues.push(
          issue('color.channel_out_of_range', 'Gain must be positive.', `gain.${name}`, g),
        );
      }
      const o = manualOffset?.[index];
      if (isFiniteNumber(o) && (o < -1 || o > 1)) {
        issues.push(
          issue('color.channel_out_of_range', 'Offset must be in [-1, 1].', `offset.${name}`, o),
        );
      }
      const gm = manualGamma?.[index];
      if (isFiniteNumber(gm) && gm <= 0) {
        issues.push(
          issue('color.channel_out_of_range', 'Gamma must be positive.', `gamma.${name}`, gm),
        );
      }
    }
    if (
      !isFiniteNumber(declared.temperature) ||
      declared.temperature <= -1 ||
      declared.temperature >= 1
    ) {
      issues.push(
        issue(
          'color.channel_out_of_range',
          'Temperature must be in (-1, 1).',
          'temperature',
          declared.temperature,
        ),
      );
    }
    if (!isFiniteNumber(declared.tint) || declared.tint <= -1 || declared.tint >= 1) {
      issues.push(
        issue('color.channel_out_of_range', 'Tint must be in (-1, 1).', 'tint', declared.tint),
      );
    }
    if (issues.length > 0 || !manualGain || !manualOffset || !manualGamma) {
      return { status: 'rejected', issues };
    }
    gain = manualGain;
    offset = manualOffset;
    gamma = manualGamma;
    temperature = declared.temperature as number;
    tint = declared.tint as number;
  } else {
    return {
      status: 'rejected',
      issues: [issue('color.invalid_value', 'Unknown balance mode.', 'mode', declared.mode)],
    };
  }

  const adjustedGain: Triple = [
    gain[0] * (1 + temperature),
    gain[1] * (1 - tint),
    gain[2] * (1 - temperature),
  ];

  const isNoOp =
    adjustedGain.every((value) => Math.abs(value - 1) <= NO_OP_TOLERANCE) &&
    offset.every((value) => Math.abs(value) <= NO_OP_TOLERANCE) &&
    gamma.every((value) => Math.abs(value - 1) <= NO_OP_TOLERANCE);
  if (isNoOp) return { status: 'converted', color: { ...source }, issues: [] };

  const first: Triple = [
    adjustedGain[0] * source.r + offset[0],
    adjustedGain[1] * source.g + offset[1],
    adjustedGain[2] * source.b + offset[2],
  ];
  const negative = [0, 1, 2]
    .filter((index) => (first[index] ?? 0) < 0)
    .map((index) => CHANNELS[index] ?? 'r');
  if (negative.length > 0) return outOfGamut(first, negative);

  const second: Triple = [
    (first[0] ?? 0) ** (gamma[0] ?? 1),
    (first[1] ?? 0) ** (gamma[1] ?? 1),
    (first[2] ?? 0) ** (gamma[2] ?? 1),
  ];
  const overflow = [0, 1, 2]
    .filter((index) => (second[index] ?? 0) > 1)
    .map((index) => CHANNELS[index] ?? 'r');
  if (overflow.length > 0) return outOfGamut(second, overflow);

  return {
    status: 'converted',
    color: { space: 'rgb', r: second[0] ?? 0, g: second[1] ?? 0, b: second[2] ?? 0 },
    issues: [],
  };
}
