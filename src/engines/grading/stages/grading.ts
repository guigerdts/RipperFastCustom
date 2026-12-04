/** Grading stage adapter for the canonical pipeline. */
import { createRasterSurface, type RasterSurface } from '../../_shared/raster/surface';
import { pipelineIssue } from '../../pipeline/contracts/issue';
import type {
  PipelineStage,
  ResourceEstimate,
  StageOutcome,
  StageValidation,
} from '../../pipeline/contracts/stage';
import { applyGrading } from '../apply';
import { gradingIssue, parseGradingParams, type GradingParams } from '../contracts';
import { toPipelineIssue } from './issues';

function surfaceOrNull(value: unknown): RasterSurface | null {
  const created = createRasterSurface(value);
  return created.ok ? created.surface : null;
}

export const gradingStage: PipelineStage = {
  id: 'grading',
  version: 1,
  requires: ['color'],
  validate(params: unknown): StageValidation {
    const parsed = parseGradingParams(params);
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
    return surface === null
      ? { pixels: 0, bytes: 0 }
      : { pixels: surface.width * surface.height, bytes: surface.data.length };
  },
  run(input: unknown, params: unknown, context): StageOutcome {
    if (context.cancelled()) {
      return {
        status: 'cancelled',
        issues: [
          pipelineIssue('pipeline.cancelled', 'Grading stage cancelled.', { stage: 'grading' }),
        ],
      };
    }
    const result = applyGrading(input, params as GradingParams, context.limits, (event) =>
      context.trace({ kind: 'operation', details: { ...event } }),
    );
    const issues = result.issues.map((issue) => toPipelineIssue(issue));
    return result.status === 'applied'
      ? { status: 'accepted', value: result.surface, issues }
      : { status: 'rejected', issues };
  },
  validateOutput(output: unknown): StageValidation {
    const surface = surfaceOrNull(output);
    return surface === null
      ? {
          ok: false,
          issues: [
            toPipelineIssue(
              gradingIssue('grading.invalid_surface', 'Grading output is not a valid surface.', {
                operation: 'grading',
              }),
              'pipeline.output_invalid',
            ),
          ],
        }
      : { ok: true, value: surface };
  },
};
