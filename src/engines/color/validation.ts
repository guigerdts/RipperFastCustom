/**
 * Small, shared type guards for the color engine.
 *
 * They are intentionally strict: a non-finite number is never a valid channel,
 * a normalised value is always finite, and a non-empty string must contain a
 * non-whitespace character. No guard coerces or clamps.
 *
 * Color-value validation lives here too, so the conversion dispatcher and the
 * space/operation modules can share it without importing each other.
 */
import { COLOR_SPACES } from './contracts/color';
import { createIssue, toJsonValue, type Issue } from './contracts/issue';

const RGB_CHANNELS = ['r', 'g', 'b'] as const;
const CMYK_CHANNELS = ['c', 'm', 'y', 'k'] as const;

/** True for a finite number; rejects NaN, infinities and non-numbers. */
export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** True for a finite number inside the normalised `[0, 1]` range. */
export function isNormalizedValue(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0 && value <= 1;
}

/** True for a string with at least one non-whitespace character. */
export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Narrows an unknown value to a plain object record, never an array. */
export function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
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

function validateFiniteChannels(
  record: Record<string, unknown>,
  channels: readonly string[],
  expected: string,
): Issue[] {
  const issues: Issue[] = [];
  for (const channel of channels) {
    const value = record[channel];
    if (!isFiniteNumber(value)) {
      issues.push(
        createIssue('color.non_finite_channel', `Channel "${channel}" must be a finite number.`, {
          offendingValue: toJsonValue(value),
          expected,
          parameter: channel,
        }),
      );
    }
  }
  return issues;
}

/**
 * Validates any value as a ColorValue. Returns every structural, finiteness
 * and range diagnostic found; an empty list means the value is valid.
 */
export function validateColorValue(value: unknown): Issue[] {
  const record = asRecord(value);
  if (record === undefined) {
    return [
      createIssue('color.invalid_value', 'A color value must be an object.', {
        offendingValue: toJsonValue(value),
        expected: 'an RGB, CMYK, spot, XYZ, Lab, LCH or HSB color object',
      }),
    ];
  }

  if (record.space === 'rgb') return validateNormalizedChannels(record, RGB_CHANNELS);
  if (record.space === 'cmyk') return validateNormalizedChannels(record, CMYK_CHANNELS);
  if (record.space === 'spot') return validateSpot(record);

  if (record.space === 'xyz') {
    return validateFiniteChannels(record, ['x', 'y', 'z'], 'a finite number');
  }
  if (record.space === 'lab') {
    return validateFiniteChannels(record, ['l', 'a', 'b'], 'a finite number');
  }
  if (record.space === 'lch') {
    const issues = validateFiniteChannels(record, ['l', 'c'], 'a finite number');
    if (isFiniteNumber(record.c) && record.c < 0) {
      issues.push(
        createIssue('color.channel_out_of_range', 'Chroma must not be negative.', {
          offendingValue: record.c,
          expected: '>= 0',
          parameter: 'c',
        }),
      );
    }
    if (record.h !== null && !isFiniteNumber(record.h)) {
      issues.push(
        createIssue('color.non_finite_channel', 'Hue must be null or a finite number.', {
          offendingValue: toJsonValue(record.h),
          expected: 'null or a finite number',
          parameter: 'h',
        }),
      );
    }
    return issues;
  }
  if (record.space === 'hsb') {
    const issues = validateFiniteChannels(record, ['h', 's', 'b'], 'a finite number');
    for (const channel of ['s', 'b'] as const) {
      const value = record[channel];
      if (isFiniteNumber(value) && (value < 0 || value > 1)) {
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

  return [
    createIssue('color.unknown_space', 'Unknown color space.', {
      offendingValue: toJsonValue(record.space),
      expected: COLOR_SPACES.join(' | '),
      parameter: 'space',
    }),
  ];
}
