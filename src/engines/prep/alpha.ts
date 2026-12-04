/** Alpha threshold and defringe using the existing morphology erosion. */
import { asRecord, isFiniteNumber, isNormalizedValue } from '../_shared/numeric/guards';
import {
  createRasterSurface,
  readNormalized,
  writeNormalized,
  writeSample,
} from '../_shared/raster/surface';
import { diskKernel, MAX_KERNEL_RADIUS } from '../morphology/kernels';
import { erodeMask } from '../morphology';
import type { CoveragePlane } from '../morphology/contracts/mask';
import type { AlphaParams, PrepResult } from './contracts/operations';
import { prepIssue, type PrepIssue } from './contracts/issue';
import { createLike } from './surface';

type ParsedAlpha = { ok: true; value: AlphaParams } | { ok: false; issues: readonly PrepIssue[] };

export function parseAlpha(value: unknown): ParsedAlpha {
  const record = asRecord(value);
  const threshold = record?.threshold;
  const radius = record?.defringeRadiusPx;
  if (
    !isNormalizedValue(threshold) ||
    !isFiniteNumber(radius) ||
    !Number.isInteger(radius) ||
    radius < 0 ||
    radius > MAX_KERNEL_RADIUS
  ) {
    return {
      ok: false,
      issues: [
        prepIssue(
          'prep.selection_invalid',
          'Alpha cleanup needs a [0,1] threshold and an integer radius.',
          { operation: 'alpha' },
        ),
      ],
    };
  }
  return { ok: true, value: { threshold, defringeRadiusPx: radius } };
}

export function cleanupAlpha(surface: unknown, paramsInput: unknown): PrepResult {
  const parsed = parseAlpha(paramsInput);
  if (!parsed.ok) return { status: 'rejected', issues: parsed.issues };
  const created = createRasterSurface(surface);
  if (!created.ok || created.surface.channels < 4) {
    return {
      status: 'rejected',
      issues: [
        prepIssue('prep.alpha_missing', 'Alpha cleanup needs a surface with an alpha channel.', {
          operation: 'alpha',
        }),
      ],
    };
  }
  const input = created.surface;
  const alphaPlane = createRasterSurface({
    width: input.width,
    height: input.height,
    channels: 1,
    format: 'u8',
    layout: input.layout,
    data: new Uint8Array(input.width * input.height),
  });
  if (!alphaPlane.ok) {
    return {
      status: 'rejected',
      issues: [
        prepIssue('prep.invalid_surface', 'Alpha plane could not be created.', {
          operation: 'alpha',
        }),
      ],
    };
  }

  for (let y = 0; y < input.height; y += 1) {
    for (let x = 0; x < input.width; x += 1) {
      const sample = readNormalized(input, x, y, 3);
      const thresholded = sample < parsed.value.threshold ? 0 : sample;
      writeSample(alphaPlane.surface, x, y, 0, Math.floor(thresholded * 255 + 0.5));
    }
  }

  const eroded = erodeMask(
    alphaPlane.surface as CoveragePlane,
    diskKernel(parsed.value.defringeRadiusPx),
  );
  if (eroded.status === 'rejected') {
    return {
      status: 'rejected',
      issues: eroded.issues.map((issue) =>
        prepIssue('prep.cleanup_invalid', issue.message, {
          operation: 'alpha',
          parameter: issue.context.parameter,
          details: { code: issue.code },
        }),
      ),
    };
  }

  const output = createLike(input, 4);
  for (let y = 0; y < output.height; y += 1) {
    for (let x = 0; x < output.width; x += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        writeNormalized(output, x, y, channel, readNormalized(input, x, y, channel));
      }
      writeNormalized(output, x, y, 3, (eroded.mask.data[y * output.width + x] ?? 0) / 255);
    }
  }
  return { status: 'applied', surface: output, issues: [] };
}
