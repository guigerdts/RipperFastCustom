/**
 * sRGB transfer functions, exactly as specified by IEC 61966-2-1.
 *
 * Pure, deterministic and host-free. Inputs must be finite numbers in `[0,1]`;
 * invalid input throws a RangeError rather than being clamped. This module is
 * the color engine's first real consumer of the shared numeric guards.
 */
import { isFiniteNumber } from '../../_shared/numeric/guards';
import {
  SRGB_DENOMINATOR,
  SRGB_DECODE_THRESHOLD,
  SRGB_EPSILON,
  SRGB_GAMMA,
  SRGB_OFFSET,
  SRGB_SLOPE,
} from './constants';

function requireNormalized(value: number, name: string): void {
  if (!isFiniteNumber(value) || value < 0 || value > 1) {
    throw new RangeError(`${name} must be a finite number in [0, 1]`);
  }
}

/** Encoded sRGB code value to linear-light component. */
export function srgbDecode(encoded: number): number {
  requireNormalized(encoded, 'sRGB encoded value');
  return encoded <= SRGB_DECODE_THRESHOLD
    ? encoded / SRGB_SLOPE
    : Math.pow((encoded + SRGB_OFFSET) / SRGB_DENOMINATOR, SRGB_GAMMA);
}

/** Linear-light component to encoded sRGB code value. */
export function srgbEncode(linear: number): number {
  requireNormalized(linear, 'sRGB linear value');
  return linear <= SRGB_EPSILON
    ? SRGB_SLOPE * linear
    : SRGB_DENOMINATOR * Math.pow(linear, 1 / SRGB_GAMMA) - SRGB_OFFSET;
}
