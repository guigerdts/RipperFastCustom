/**
 * Erosion and dilation.
 *
 * Both operations are lattice min/max filters over one coverage plane:
 *
 *   erosion(x)  = min over b in B of m(x + b)
 *   dilation(x) = max over b in B of m(x - b)
 *
 * The subtraction in the dilation index is the set-theoretic definition: a cell
 * is in the dilation when some offset of the structuring element, translated
 * back, lands on covered sample. For a symmetric element it is the familiar
 * max-over-neighbours; for an asymmetric one it is the reflected scan, which is
 * what makes `erode_B(m) = 255 - dilate_B(255 - m)` hold when the boundary is
 * swapped. Neither operation rounds: samples are integers and `Math.min` /
 * `Math.max` return one of them unchanged.
 *
 * Intermediate coverage is preserved, never binarised. A plane of `0..255`
 * values erodes to local minima and dilates to local maxima.
 */

import type {
  BoundaryPolicy,
  CoveragePlane,
  MorphologyOptions,
  MorphologyResult,
  StructuringElement,
} from './contracts/mask';
import type { Issue } from './contracts/issue';
import { parseKernel } from './kernels';
import { parseBoundary, parseMask } from './validation';

/** A validated operation input; all three pieces are ready to use. */
export interface OperationInput {
  readonly mask: CoveragePlane;
  readonly kernel: StructuringElement;
  readonly boundary: BoundaryPolicy;
}

export type ParsedOperationInput =
  | { readonly ok: true; readonly input: OperationInput }
  | { readonly ok: false; readonly issues: readonly Issue[] };

/**
 * Validates the three inputs of a morphology operation, reporting every problem
 * across mask, kernel and options instead of stopping at the first one.
 */
export function parseOperationInput(
  mask: unknown,
  kernel: unknown,
  options: MorphologyOptions | undefined,
): ParsedOperationInput {
  const parsedMask = parseMask(mask);
  const parsedKernel = parseKernel(kernel);
  const parsedBoundary = parseBoundary(options);

  if (!parsedMask.ok || !parsedKernel.ok || !parsedBoundary.ok) {
    const issues: Issue[] = [];
    if (!parsedMask.ok) issues.push(...parsedMask.issues);
    if (!parsedKernel.ok) issues.push(...parsedKernel.issues);
    if (!parsedBoundary.ok) issues.push(...parsedBoundary.issues);
    return { ok: false, issues };
  }

  return {
    ok: true,
    input: {
      mask: parsedMask.mask,
      kernel: parsedKernel.kernel,
      boundary: parsedBoundary.boundary,
    },
  };
}

/** Reads a sample, applying the declared out-of-canvas policy. */
function sampleAt(mask: CoveragePlane, x: number, y: number, boundary: BoundaryPolicy): number {
  if (x < 0 || y < 0 || x >= mask.width || y >= mask.height) {
    return boundary === 'full' ? 255 : 0;
  }
  return mask.data[y * mask.width + x] ?? 0;
}

/** Erosion on an already validated input. */
export function applyErosion(input: OperationInput): CoveragePlane {
  const { mask, kernel, boundary } = input;
  const { width, height } = mask;
  const out = new Uint8Array(width * height);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let value = 255;
      for (const { dx, dy } of kernel.offsets) {
        const sample = sampleAt(mask, x + dx, y + dy, boundary);
        if (sample < value) value = sample;
      }
      out[y * width + x] = value;
    }
  }

  return { width, height, data: out };
}

/** Dilation on an already validated input, scanning the reflected offsets. */
export function applyDilation(input: OperationInput): CoveragePlane {
  const { mask, kernel, boundary } = input;
  const { width, height } = mask;
  const out = new Uint8Array(width * height);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let value = 0;
      for (const { dx, dy } of kernel.offsets) {
        const sample = sampleAt(mask, x - dx, y - dy, boundary);
        if (sample > value) value = sample;
      }
      out[y * width + x] = value;
    }
  }

  return { width, height, data: out };
}

function rejected(issues: readonly Issue[]): MorphologyResult {
  return { status: 'rejected', issues };
}

/** Shrinks coverage: a cell keeps the minimum coverage of its kernel. */
export function erodeMask(
  mask: CoveragePlane,
  kernel: StructuringElement,
  options?: MorphologyOptions,
): MorphologyResult {
  const parsed = parseOperationInput(mask, kernel, options);
  if (!parsed.ok) return rejected(parsed.issues);
  return { status: 'computed', operation: 'erode', mask: applyErosion(parsed.input), issues: [] };
}

/** Grows coverage: a cell takes the maximum coverage of its kernel. */
export function dilateMask(
  mask: CoveragePlane,
  kernel: StructuringElement,
  options?: MorphologyOptions,
): MorphologyResult {
  const parsed = parseOperationInput(mask, kernel, options);
  if (!parsed.ok) return rejected(parsed.issues);
  return { status: 'computed', operation: 'dilate', mask: applyDilation(parsed.input), issues: [] };
}
