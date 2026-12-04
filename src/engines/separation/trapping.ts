/** Raster trapping: geometry from Color Science, morphology from its own engine. */
import { computeTrapOffset } from '../color/trapping';
import type { CoveragePlane } from '../morphology/contracts/mask';
import { diskKernel } from '../morphology/kernels';
import { dilateMask, erodeMask } from '../morphology/morphology';
import type { TrapRecord, TrappingParams } from './contracts';
import { toCoveragePlane } from './channels';

export interface TrappingOutcome {
  readonly values: Float64Array;
  readonly record: TrapRecord;
}

/** Expands or chokes one channel using the declared straight-edge geometry. */
export function applyTrapping(
  values: Float64Array,
  width: number,
  height: number,
  params: TrappingParams,
): TrappingOutcome {
  const geometry = computeTrapOffset({
    from: { x: 0, y: 0 },
    to: { x: 1, y: 0 },
    parameters: {
      operation: params.operation,
      inkSide: params.inkSide,
      distance: params.distancePx,
    },
  });
  if (geometry.status !== 'computed') {
    throw new RangeError(geometry.issues[0]?.message ?? 'Trap geometry failed.');
  }

  const plane: CoveragePlane = { width, height, data: toCoveragePlane(values, width, height) };
  const radius = Math.max(1, Math.round(params.distancePx));
  const kernel = diskKernel(radius);
  const result =
    params.operation === 'expand'
      ? dilateMask(plane, kernel, { outside: 'empty' })
      : erodeMask(plane, kernel, { outside: 'empty' });
  if (result.status !== 'computed') {
    throw new RangeError(result.issues[0]?.message ?? 'Morphological trap failed.');
  }

  const output = new Float64Array(values.length);
  for (let index = 0; index < output.length; index += 1) {
    output[index] = (result.mask.data[index] ?? 0) / 255;
  }
  return {
    values: output,
    record: {
      channelId: params.channelId,
      operation: params.operation,
      inkSide: params.inkSide,
      distancePx: params.distancePx,
      signedDistance: geometry.offset.signedDistance,
      displacement: geometry.offset.displacement,
    },
  };
}
