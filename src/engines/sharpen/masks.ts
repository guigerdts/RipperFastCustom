/** Luminance-gradient edge protection for image sharpening. */
import { isFiniteNumber } from '../_shared/numeric/guards';

function at(plane: Float64Array, width: number, height: number, x: number, y: number): number {
  const cx = x < 0 ? 0 : x >= width ? width - 1 : x;
  const cy = y < 0 ? 0 : y >= height ? height - 1 : y;
  return plane[cy * width + cx] ?? 0;
}

/**
 * Attenuates sharpening on strong luminance gradients. `plane` is linear
 * luminance; the returned multiplier is `1 - edgeProtection * gradient`.
 */
export function edgeMask(
  plane: Float64Array,
  width: number,
  height: number,
  x: number,
  y: number,
  edgeProtection: number,
): number {
  if (!isFiniteNumber(edgeProtection) || edgeProtection < 0 || edgeProtection > 1) {
    throw new RangeError('edgeProtection must be a finite number in [0,1].');
  }
  if (plane.length !== width * height)
    throw new RangeError('Plane length disagrees with its dimensions.');
  const center = at(plane, width, height, x, y);
  const gradient = Math.max(
    Math.abs(center - at(plane, width, height, x - 1, y)),
    Math.abs(center - at(plane, width, height, x + 1, y)),
    Math.abs(center - at(plane, width, height, x, y - 1)),
    Math.abs(center - at(plane, width, height, x, y + 1)),
  );
  return 1 - edgeProtection * Math.min(1, gradient);
}

export { noiseGate } from './usm';
