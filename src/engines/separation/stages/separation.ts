/** Separation stage adapter for the canonical pipeline. */
import { asRecord, isFiniteNumber } from '../../_shared/numeric/guards';
import { createRasterSurface, type RasterSurface } from '../../_shared/raster/surface';
import { pipelineIssue } from '../../pipeline/contracts/issue';
import type {
  PipelineStage,
  ResourceEstimate,
  StageOutcome,
  StageValidation,
} from '../../pipeline/contracts/stage';
import { applySeparation } from '../apply';
import { parseSeparationParams, separationIssue, type SeparationParams } from '../contracts';
import { toPipelineIssue } from './issues';

function surfaceOrNull(value: unknown): RasterSurface | null {
  const created = createRasterSurface(value);
  return created.ok ? created.surface : null;
}

function isValidPlanes(value: unknown): boolean {
  const record = asRecord(value);
  return (
    record !== undefined &&
    Array.isArray(record.planes) &&
    record.planes.length > 0 &&
    record.planes.every((plane) => {
      const item = asRecord(plane);
      return (
        item !== undefined &&
        typeof item.id === 'string' &&
        isFiniteNumber(item.width) &&
        isFiniteNumber(item.height) &&
        (item.format === 'u8' || item.format === 'u16' || item.format === 'f32') &&
        ArrayBuffer.isView(item.data)
      );
    })
  );
}

export const separationStage: PipelineStage = {
  id: 'separation',
  version: 1,
  requires: ['sharpening'],
  validate(params: unknown): StageValidation {
    const parsed = parseSeparationParams(params);
    if (!parsed.ok) {
      return {
        ok: false,
        issues: parsed.issues.map((issue) => toPipelineIssue(issue, 'pipeline.validation_failed')),
      };
    }
    return { ok: true, value: parsed.value };
  },
  estimate(_params: unknown, input: unknown): ResourceEstimate {
    const surface = surfaceOrNull(input);
    if (surface === null) return { pixels: 0, bytes: 0 };
    const sampleBytes = surface.format === 'u8' ? 1 : surface.format === 'u16' ? 2 : 4;
    return { pixels: surface.width * surface.height, bytes: surface.data.length * sampleBytes };
  },
  run(input: unknown, params: unknown, context): StageOutcome {
    if (context.cancelled()) {
      return {
        status: 'cancelled',
        issues: [
          pipelineIssue('pipeline.cancelled', 'Separation stage cancelled.', {
            stage: 'separation',
          }),
        ],
      };
    }
    const result = applySeparation(
      input,
      params as SeparationParams,
      {
        limits: context.limits,
        cancelled: context.cancelled,
      },
      (event) => context.trace({ kind: 'operation', details: { ...event } }),
    );
    const issues = result.issues.map((issue) => toPipelineIssue(issue));
    return result.status === 'applied'
      ? { status: 'accepted', value: result, issues }
      : { status: 'rejected', issues };
  },
  validateOutput(output: unknown): StageValidation {
    return isValidPlanes(output)
      ? { ok: true, value: output }
      : {
          ok: false,
          issues: [
            toPipelineIssue(
              separationIssue(
                'separation.invalid_surface',
                'Separation output is not a valid plane set.',
                {
                  operation: 'separation',
                },
              ),
              'pipeline.output_invalid',
            ),
          ],
        };
  },
};
