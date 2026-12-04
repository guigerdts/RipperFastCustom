/** Halo suppression by clamping to the local linear min/max plus allowance. */
import { isFiniteNumber } from '../_shared/numeric/guards';
import { MAX_SHARPEN_RADIUS_PX } from './contracts';

function at(plane: Float64Array, width: number, height: number, x: number, y: number): number {
  const cx = x < 0 ? 0 : x >= width ? width - 1 : x;
  const cy = y < 0 ? 0 : y >= height ? height - 1 : y;
  return plane[cy * width + cx] ?? 0;
}

/** Clamps an overshooting value to the neighbourhood range expanded by `haloLimit`. */
export function haloClamp(
  value: number,
  plane: Float64Array,
  width: number,
  height: number,
  x: number,
  y: number,
  radiusPx: number,
  haloLimit: number,
): number {
  if (!isFiniteNumber(value)) throw new RangeError('Halo clamp needs a finite value.');
  if (!isFiniteNumber(haloLimit) || haloLimit < 0 || haloLimit > 1) {
    throw new RangeError('haloLimit must be a finite number in [0,1].');
  }
  if (!isFiniteNumber(radiusPx) || radiusPx <= 0) {
    throw new RangeError('radiusPx must be a finite positive number.');
  }
  if (plane.length !== width * height)
    throw new RangeError('Plane length disagrees with its dimensions.');
  const radius = Math.min(MAX_SHARPEN_RADIUS_PX, Math.ceil(radiusPx));
  let minimum = Number.POSITIVE_INFINITY;
  let maximum = Number.NEGATIVE_INFINITY;
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const sample = at(plane, width, height, x + dx, y + dy);
      if (sample < minimum) minimum = sample;
      if (sample > maximum) maximum = sample;
    }
  }
  const lower = minimum - haloLimit;
  const upper = maximum + haloLimit;
  return value < lower ? lower : value > upper ? upper : value;
}
