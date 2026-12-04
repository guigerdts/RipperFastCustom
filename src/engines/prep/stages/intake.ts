/** Intake stage: validates and passes a canonical surface through unchanged. */
import { asRecord } from '../../_shared/numeric/guards';
import { createRasterSurface, type RasterSurface } from '../../_shared/raster/surface';
import type {
  StageOutcome,
  StageValidation,
  PipelineStage,
  ResourceEstimate,
} from '../../pipeline/contracts/stage';
import { pipelineIssue } from '../../pipeline/contracts/issue';
import { prepIssue } from '../contracts/issue';
import { toPipelineIssues } from './issues';

function surfaceOrNull(value: unknown): RasterSurface | null {
  const created = createRasterSurface(value);
  return created.ok ? created.surface : null;
}

export const intakeStage: PipelineStage = {
  id: 'intake',
  version: 1,
  requires: [],
  validate(params: unknown): StageValidation {
    if (params === undefined || params === null) return { ok: true, value: {} };
    if (asRecord(params) === undefined) {
      return {
        ok: false,
        issues: [
          pipelineIssue('pipeline.validation_failed', 'Intake params must be an object.', {
            stage: 'intake',
          }),
        ],
      };
    }
    return { ok: true, value: params };
  },
  estimate(_params: unknown, input: unknown): ResourceEstimate {
    const surface = surfaceOrNull(input);
    return surface === null
      ? { pixels: 0, bytes: 0 }
      : { pixels: surface.width * surface.height, bytes: surface.data.length };
  },
  run(input: unknown, _params: unknown, context): StageOutcome {
    if (context.cancelled()) {
      return {
        status: 'cancelled',
        issues: [pipelineIssue('pipeline.cancelled', 'Intake cancelled.', { stage: 'intake' })],
      };
    }
    context.trace({ kind: 'operation', details: { operation: 'intake-validate', fraction: 0 } });
    const parsed = createRasterSurface(input);
    context.trace({ kind: 'operation', details: { operation: 'intake-validate', fraction: 1 } });
    if (!parsed.ok) {
      return {
        status: 'rejected',
        issues: toPipelineIssues(
          [
            prepIssue('prep.invalid_surface', 'Intake needs a canonical RasterSurface.', {
              operation: 'intake',
            }),
          ],
          'pipeline.stage_failed',
        ),
      };
    }
    return { status: 'accepted', value: input, issues: [] };
  },
  validateOutput(output: unknown): StageValidation {
    const surface = surfaceOrNull(output);
    return surface === null
      ? {
          ok: false,
          issues: [
            pipelineIssue('pipeline.output_invalid', 'Intake output is not a valid surface.', {
              stage: 'intake',
            }),
          ],
        }
      : { ok: true, value: surface };
  },
};
