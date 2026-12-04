/** Explicit device-space RGB → CMYK, delegated to Colour Science. */
import type { CmykColor, RgbColor } from '../color/contracts/color';
import { convertColor } from '../color/conversion';
import type { SeparationTransform } from './contracts';

export interface DeviceCmyk {
  readonly c: number;
  readonly m: number;
  readonly y: number;
  readonly k: number;
  readonly transform: SeparationTransform;
}

/**
 * The naive device algebra already declared by Color Science. This is NOT ICC
 * colorimetry; the returned transform records `device-approximation` and
 * `icc: false` so the distinction cannot be lost downstream.
 */
export function separateDeviceCmyk(rgb: RgbColor): DeviceCmyk {
  const result = convertColor({ source: rgb, target: 'cmyk' });
  if (result.status !== 'converted') {
    throw new RangeError(result.issues[0]?.message ?? 'RGB to CMYK conversion failed.');
  }
  const cmyk = result.color as CmykColor;
  return { c: cmyk.c, m: cmyk.m, y: cmyk.y, k: cmyk.k, transform: result.transform };
}
