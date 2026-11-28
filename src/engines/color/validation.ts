/**
 * Small, shared type guards for the color engine.
 *
 * They are intentionally strict: a non-finite number is never a valid channel,
 * a normalised value is always finite, and a non-empty string must contain a
 * non-whitespace character. No guard coerces or clamps.
 */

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
