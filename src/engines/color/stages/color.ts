/** Colour stage adapter for the canonical pipeline. */
import { createRasterSurface, type RasterSurface } from '../../_shared/raster/surface';
import type {
  PipelineStage,
  ResourceEstimate,
  StageOutcome,
  StageValidation,
} from '../../pipeline/contracts/stage';
import { pipelineIssue } from '../../pipeline/contracts/issue';
import { applyColorStage } from './apply';
import { parseColorStageParams } from './contracts';
import { colorIssue } from './issues';

function surfaceOrNull(value: unknown): RasterSurface | null {
  const created = createRasterSurface(value);
  return created.ok ? created.surface : null;
}

export const colorStage: PipelineStage = {
  id: 'color',
  version: 1,
  requires: ['intake'],
  validate(params: unknown): StageValidation {
    const parsed = parseColorStageParams(params);
    if (!parsed.ok) return { ok: false, issues: parsed.issues };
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
          pipelineIssue('pipeline.cancelled', 'Colour stage cancelled.', { stage: 'color' }),
        ],
      };
    }
    const result = applyColorStage(
      input,
      params as ReturnType<typeof parseColorStageParams> extends { ok: true; value: infer V }
        ? V
        : never,
      (event) => context.trace({ kind: 'operation', details: { ...event } }),
    );
    if (result.status !== 'applied') return { status: 'rejected', issues: result.issues };
    return { status: 'accepted', value: result.surface, issues: result.issues };
  },
  validateOutput(output: unknown): StageValidation {
    const surface = surfaceOrNull(output);
    return surface === null
      ? {
          ok: false,
          issues: [
            colorIssue(
              {
                code: 'color.invalid_value',
                severity: 'error',
                scope: 'color',
                message: 'Colour output is not a valid surface.',
                context: {},
              },
              'color',
              'pipeline.output_invalid',
            ),
          ],
        }
      : { ok: true, value: surface };
  },
};
