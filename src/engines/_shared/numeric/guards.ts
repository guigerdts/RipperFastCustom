/**
 * Numeric guards and the one quantisation rule shared by the engines.
 *
 * Strict by design: no guard coerces, clamps or rounds. Clamping is an explicit
 * operation at a declared boundary, never an accident of a type guard.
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

/** Explicit clamp into `[0, 1]`. */
export function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/** The single 16-bit quantisation rule: `floor(x*65535+0.5)/65535`. */
export function quantiseU16(value: number): number {
  if (!isFiniteNumber(value)) throw new Error('quantiseU16 requires a finite value');
  return Math.floor(value * 65535 + 0.5);
}
