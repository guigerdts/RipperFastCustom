/**
 * Shared validation for the morphology engine.
 *
 * Validation is strict and never coerces: a dimension must be a positive safe
 * integer, a data buffer must be a `Uint8Array` of exactly `width * height`
 * samples, and a boundary policy must be a declared value. Nothing is clamped
 * and nothing is guessed.
 */

import type { BoundaryPolicy, CoveragePlane, MorphologyOptions } from './contracts/mask';
import { BOUNDARY_POLICIES } from './contracts/mask';
import { createIssue, toJsonValue } from './contracts/issue';
import type { Issue } from './contracts/issue';

/** True for a finite number; rejects NaN, infinities and non-numbers. */
export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** True for a finite integer `>= 0`. */
export function isNonNegativeInteger(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 0;
}

/** Narrows an unknown value to a plain object record, never an array. */
export function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

export type ParsedMask =
  | { readonly ok: true; readonly mask: CoveragePlane }
  | { readonly ok: false; readonly issues: readonly Issue[] };

/**
 * Validates a coverage plane. Dimensions, the sample buffer and the exact
 * length are checked independently so one malformed plane reports every
 * problem, not only the first.
 */
export function parseMask(value: unknown): ParsedMask {
  const record = asRecord(value);
  if (record === undefined) {
    return {
      ok: false,
      issues: [
        createIssue('mask.invalid_data', 'A coverage plane must be an object.', {
          offendingValue: toJsonValue(value),
          expected: 'an object with width, height and data',
        }),
      ],
    };
  }

  const issues: Issue[] = [];
  const { width, height, data } = record;

  const widthValid = isFiniteNumber(width) && Number.isInteger(width) && width > 0;
  const heightValid = isFiniteNumber(height) && Number.isInteger(height) && height > 0;

  if (!widthValid) {
    issues.push(
      createIssue('mask.invalid_dimensions', 'Plane width must be a positive integer.', {
        offendingValue: toJsonValue(width),
        expected: 'a positive integer',
        parameter: 'width',
      }),
    );
  }
  if (!heightValid) {
    issues.push(
      createIssue('mask.invalid_dimensions', 'Plane height must be a positive integer.', {
        offendingValue: toJsonValue(height),
        expected: 'a positive integer',
        parameter: 'height',
      }),
    );
  }

  if (!(data instanceof Uint8Array)) {
    issues.push(
      createIssue('mask.invalid_data', 'Plane data must be a Uint8Array of coverage samples.', {
        offendingValue: toJsonValue(data),
        expected: 'a Uint8Array in [0, 255]',
        parameter: 'data',
      }),
    );
  }

  if (widthValid && heightValid) {
    const cells = width * height;
    if (!Number.isSafeInteger(cells)) {
      issues.push(
        createIssue('mask.invalid_dimensions', 'Plane dimensions are too large to address.', {
          offendingValue: { width, height },
          expected: 'width * height within the safe integer range',
          parameter: 'width',
        }),
      );
    } else if (data instanceof Uint8Array && data.length !== cells) {
      issues.push(
        createIssue(
          'mask.invalid_data_length',
          'Plane data length does not match its dimensions.',
          {
            offendingValue: data.length,
            expected: `${cells} samples (width * height)`,
            parameter: 'data',
          },
        ),
      );
    }
  }

  if (issues.length > 0) return { ok: false, issues };

  if (!isFiniteNumber(width) || !isFiniteNumber(height) || !(data instanceof Uint8Array)) {
    return {
      ok: false,
      issues: [
        createIssue('mask.invalid_data', 'The coverage plane could not be read.', {
          offendingValue: toJsonValue(value),
          expected: 'a complete coverage plane',
        }),
      ],
    };
  }

  return { ok: true, mask: { width, height, data } };
}

export type ParsedBoundary =
  | { readonly ok: true; readonly boundary: BoundaryPolicy }
  | { readonly ok: false; readonly issues: readonly Issue[] };

function isBoundaryPolicy(value: unknown): value is BoundaryPolicy {
  return typeof value === 'string' && (BOUNDARY_POLICIES as readonly string[]).includes(value);
}

/** Reads `options.outside`, defaulting to `'empty'`. */
export function parseBoundary(value: MorphologyOptions | undefined): ParsedBoundary {
  if (value === undefined) return { ok: true, boundary: 'empty' };

  const record = asRecord(value);
  if (record === undefined) {
    return {
      ok: false,
      issues: [
        createIssue('operation.invalid_boundary', 'Morphology options must be an object.', {
          offendingValue: toJsonValue(value),
          expected: 'an object with an optional outside policy',
          parameter: 'options',
        }),
      ],
    };
  }

  const outside = record.outside;
  if (outside === undefined) return { ok: true, boundary: 'empty' };
  if (!isBoundaryPolicy(outside)) {
    return {
      ok: false,
      issues: [
        createIssue('operation.invalid_boundary', 'Unknown canvas boundary policy.', {
          offendingValue: toJsonValue(outside),
          expected: BOUNDARY_POLICIES.join(' | '),
          parameter: 'outside',
        }),
      ],
    };
  }

  return { ok: true, boundary: outside };
}
