/**
 * Stroke expansion.
 *
 * Expanding a stroke is dilation by a disk of radius `r` cells, expressed as a
 * convenience because the radius is the parameter a prepress operator reasons
 * about. The radius is in cells, not in points, millimetres or pixels of a
 * particular document; the engine performs no unit conversion (DOMAIN-MODEL I9).
 * A caller that needs a physical expansion converts it to cells itself and
 * records that conversion outside this engine.
 *
 * `r = 0` is the identity. Expansion is isotropic only up to the discrete disk:
 * a radius of one cell adds the 4-connected neighbours, not a circle, and a
 * larger radius approximates a disk on the cell grid.
 */

import type { CoveragePlane, MorphologyOptions, MorphologyResult } from './contracts/mask';
import { createIssue, toJsonValue } from './contracts/issue';
import type { Issue } from './contracts/issue';
import { diskKernel, MAX_KERNEL_RADIUS } from './kernels';
import { applyDilation } from './morphology';
import { isNonNegativeInteger, parseBoundary, parseMask } from './validation';

/**
 * Expands coverage by `radiusCells` using a discrete disk. Invalid masks,
 * boundary policies and radii are all reported together; nothing is expanded.
 */
export function expandStroke(
  mask: CoveragePlane,
  radiusCells: number,
  options?: MorphologyOptions,
): MorphologyResult {
  const parsedMask = parseMask(mask);
  const parsedBoundary = parseBoundary(options);
  const issues: Issue[] = [];

  if (!parsedMask.ok) issues.push(...parsedMask.issues);
  if (!parsedBoundary.ok) issues.push(...parsedBoundary.issues);
  if (!isNonNegativeInteger(radiusCells) || radiusCells > MAX_KERNEL_RADIUS) {
    issues.push(
      createIssue(
        'stroke.invalid_radius',
        'A stroke radius must be an integer number of cells within the supported bound.',
        {
          offendingValue: toJsonValue(radiusCells),
          expected: `an integer in [0, ${MAX_KERNEL_RADIUS}]`,
          parameter: 'radiusCells',
        },
      ),
    );
  }

  if (issues.length > 0) return { status: 'rejected', issues };
  if (!parsedMask.ok || !parsedBoundary.ok) {
    return {
      status: 'rejected',
      issues: [
        createIssue('mask.invalid_data', 'The stroke input could not be read.', {
          offendingValue: toJsonValue(mask),
          expected: 'a coverage plane and a valid radius',
        }),
      ],
    };
  }

  const expanded = applyDilation({
    mask: parsedMask.mask,
    kernel: diskKernel(radiusCells),
    boundary: parsedBoundary.boundary,
  });

  return { status: 'computed', operation: 'expand-stroke', mask: expanded, issues: [] };
}
