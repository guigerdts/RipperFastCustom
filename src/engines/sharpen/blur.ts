/**
 * Separable Gaussian blur over one floating-point plane.
 *
 * `radiusPx` is a pixel count, not a physical unit: sigma is `radiusPx / 2`
 * and the kernel window is `ceil(radiusPx)` taps on each side. The kernel is
 * built deterministically, normalised once and applied horizontally then
 * vertically. Samples outside the plane are clamped to the edge.
 */
import { isFiniteNumber } from '../_shared/numeric/guards';
import { MAX_SHARPEN_RADIUS_PX } from './contracts';

export function gaussianKernel(radiusPx: number): Float64Array {
  if (!isFiniteNumber(radiusPx) || radiusPx <= 0 || radiusPx > MAX_SHARPEN_RADIUS_PX) {
    throw new RangeError(`radiusPx must be a finite number in (0, ${MAX_SHARPEN_RADIUS_PX}].`);
  }
  const radius = Math.ceil(radiusPx);
  const sigma = radiusPx / 2;
  const kernel = new Float64Array(radius * 2 + 1);
  let sum = 0;
  for (let offset = -radius; offset <= radius; offset += 1) {
    const weight = Math.exp(-0.5 * (offset / sigma) ** 2);
    kernel[offset + radius] = weight;
    sum += weight;
  }
  for (let index = 0; index < kernel.length; index += 1) {
    kernel[index] = (kernel[index] ?? 0) / sum;
  }
  return kernel;
}

function sample(plane: Float64Array, width: number, height: number, x: number, y: number): number {
  const cx = x < 0 ? 0 : x >= width ? width - 1 : x;
  const cy = y < 0 ? 0 : y >= height ? height - 1 : y;
  return plane[cy * width + cx] ?? 0;
}

/** Blurs one row-major plane; the source plane is never modified. */
export function blurPlane(
  plane: Float64Array,
  width: number,
  height: number,
  radiusPx: number,
): Float64Array {
  if (plane.length !== width * height)
    throw new RangeError('Plane length disagrees with its dimensions.');
  const kernel = gaussianKernel(radiusPx);
  const radius = (kernel.length - 1) / 2;
  const horizontal = new Float64Array(plane.length);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let total = 0;
      for (let offset = -radius; offset <= radius; offset += 1) {
        total += sample(plane, width, height, x + offset, y) * (kernel[offset + radius] ?? 0);
      }
      horizontal[y * width + x] = total;
    }
  }

  const result = new Float64Array(plane.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let total = 0;
      for (let offset = -radius; offset <= radius; offset += 1) {
        total += sample(horizontal, width, height, x, y + offset) * (kernel[offset + radius] ?? 0);
      }
      result[y * width + x] = total;
    }
  }
  return result;
}
