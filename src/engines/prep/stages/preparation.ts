/** Preparation stage: applies the validated pure preparation operations. */
import { createRasterSurface, type RasterSurface } from '../../_shared/raster/surface';
import type {
  StageOutcome,
  StageValidation,
  PipelineStage,
  ResourceEstimate,
} from '../../pipeline/contracts/stage';
import { pipelineIssue } from '../../pipeline/contracts/issue';
import { applyPreparation, validatePreparationParams } from '../compose';
import { prepIssue } from '../contracts/issue';
import { toPipelineIssues } from './issues';

function surfaceOrNull(value: unknown): RasterSurface | null {
  const created = createRasterSurface(value);
  return created.ok ? created.surface : null;
}

export const preparationStage: PipelineStage = {
  id: 'preparation',
  version: 1,
  requires: ['intake'],
  validate(params: unknown): StageValidation {
    const parsed = validatePreparationParams(params);
    if (!parsed.ok) {
      return { ok: false, issues: toPipelineIssues(parsed.issues, 'pipeline.validation_failed') };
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
          pipelineIssue('pipeline.cancelled', 'Preparation cancelled.', { stage: 'preparation' }),
        ],
      };
    }
    const result = applyPreparation(input, params, (event) =>
      context.trace({ kind: 'operation', details: { ...event } }),
    );
    if (result.status !== 'applied') {
      return {
        status: 'rejected',
        issues: toPipelineIssues(result.issues, 'pipeline.stage_failed'),
      };
    }
    return { status: 'accepted', value: result.surface, issues: [] };
  },
  validateOutput(output: unknown): StageValidation {
    const surface = surfaceOrNull(output);
    return surface === null
      ? {
          ok: false,
          issues: toPipelineIssues(
            [
              prepIssue('prep.invalid_surface', 'Preparation output is not a valid surface.', {
                operation: 'preparation',
              }),
            ],
            'pipeline.output_invalid',
          ),
        }
      : { ok: true, value: surface };
  },
};
