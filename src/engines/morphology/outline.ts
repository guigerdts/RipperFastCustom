/**
 * Outline by morphological gradient.
 *
 * The outline of a plane is the difference between its dilation and its
 * erosion under the same kernel:
 *
 *   outline(x) = dilate(x) - erode(x)
 *
 * For a binary plane this is exactly the boundary band of the kernel's reach,
 * straddling the edge. For an intermediate-coverage plane it is the local
 * coverage range, which is the discrete morphological gradient; it is not a
 * vector contour and carries no sub-cell accuracy.
 *
 * The kernel must contain the origin `(0, 0)`. With the origin present the
 * dilation is never below the sample and the erosion never above it, so the
 * difference is never negative and no clamp is applied. A kernel without the
 * origin indexes different neighbours in each pass, which can make the
 * difference negative; such a kernel is rejected instead of silently wrapping
 * in the unsigned buffer.
 *
 * The band grows with the kernel reach on both sides. A one-cell outline uses a
 * cross kernel at radius 1; a wider band uses a square or disk kernel.
 */

import type {
  CoveragePlane,
  MorphologyOptions,
  MorphologyResult,
  StructuringElement,
} from './contracts/mask';
import { createIssue, toJsonValue } from './contracts/issue';
import { hasOriginOffset } from './kernels';
import { applyDilation, applyErosion, parseOperationInput } from './morphology';

/**
 * Computes the morphological gradient of a coverage plane. Both passes use the
 * same kernel and the same boundary policy.
 */
export function computeOutline(
  mask: CoveragePlane,
  kernel: StructuringElement,
  options?: MorphologyOptions,
): MorphologyResult {
  const parsed = parseOperationInput(mask, kernel, options);
  if (!parsed.ok) return { status: 'rejected', issues: parsed.issues };

  if (!hasOriginOffset(parsed.input.kernel)) {
    return {
      status: 'rejected',
      issues: [
        createIssue(
          'operation.kernel_without_origin',
          'An outline needs a structuring element that contains the origin (0, 0).',
          {
            offendingValue: toJsonValue(parsed.input.kernel.offsets),
            expected: 'a structuring element containing (0, 0)',
            parameter: 'kernel',
          },
        ),
      ],
    };
  }

  const dilated = applyDilation(parsed.input);
  const eroded = applyErosion(parsed.input);
  const out = new Uint8Array(dilated.data.length);

  for (let index = 0; index < out.length; index += 1) {
    out[index] = (dilated.data[index] ?? 0) - (eroded.data[index] ?? 0);
  }

  return {
    status: 'computed',
    operation: 'outline',
    mask: { width: dilated.width, height: dilated.height, data: out },
    issues: [],
  };
}
