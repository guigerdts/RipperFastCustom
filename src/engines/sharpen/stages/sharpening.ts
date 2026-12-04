/** Sharpening stage adapter for the canonical pipeline. */
import { createRasterSurface, type RasterSurface } from '../../_shared/raster/surface';
import { pipelineIssue } from '../../pipeline/contracts/issue';
import type {
  PipelineStage,
  ResourceEstimate,
  StageOutcome,
  StageValidation,
} from '../../pipeline/contracts/stage';
import { applySharpening } from '../apply';
import { parseSharpenParams, sharpeningIssue, type SharpenParams } from '../contracts';
import { toPipelineIssue } from './issues';

function surfaceOrNull(value: unknown): RasterSurface | null {
  const created = createRasterSurface(value);
  return created.ok ? created.surface : null;
}

export const sharpeningStage: PipelineStage = {
  id: 'sharpening',
  version: 1,
  requires: ['grading'],
  validate(params: unknown): StageValidation {
    const parsed = parseSharpenParams(params);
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
          pipelineIssue('pipeline.cancelled', 'Sharpening stage cancelled.', {
            stage: 'sharpening',
          }),
        ],
      };
    }
    const result = applySharpening(input, params as SharpenParams, context.limits, (event) =>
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
              sharpeningIssue(
                'sharpening.invalid_surface',
                'Sharpening output is not a valid surface.',
                {
                  operation: 'sharpening',
                },
              ),
              'pipeline.output_invalid',
            ),
          ],
        }
      : { ok: true, value: surface };
  },
};
