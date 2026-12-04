/** Screening stage adapter for the canonical pipeline. */
import { asRecord, isFiniteNumber } from '../../_shared/numeric/guards';
import { pipelineIssue } from '../../pipeline/contracts/issue';
import type {
  PipelineStage,
  ResourceEstimate,
  StageOutcome,
  StageValidation,
} from '../../pipeline/contracts/stage';
import { applyScreening } from '../apply';
import { parseScreeningParams, screeningIssue, type ScreeningParams } from '../contracts';
import { toPipelineIssue } from './issues';

function estimateOf(input: unknown): ResourceEstimate {
  const record = asRecord(input);
  const raw = record?.planes;
  if (!Array.isArray(raw) || raw.length === 0) return { pixels: 0, bytes: 0 };
  let pixels = 0;
  let bytes = 0;
  for (const item of raw) {
    const plane = asRecord(item);
    if (plane === undefined) continue;
    const data = plane.data;
    if (isFiniteNumber(plane.width) && isFiniteNumber(plane.height))
      pixels = plane.width * plane.height;
    if (ArrayBuffer.isView(data)) bytes += data.byteLength;
  }
  return { pixels, bytes };
}

export const screeningStage: PipelineStage = {
  id: 'screening',
  version: 1,
  requires: ['separation'],
  validate(params: unknown): StageValidation {
    const parsed = parseScreeningParams(params);
    if (!parsed.ok) {
      return {
        ok: false,
        issues: parsed.issues.map((issue) => toPipelineIssue(issue, 'pipeline.validation_failed')),
      };
    }
    return { ok: true, value: parsed.value };
  },
  estimate(_params: unknown, input: unknown): ResourceEstimate {
    return estimateOf(input);
  },
  run(input: unknown, params: unknown, context): StageOutcome {
    if (context.cancelled()) {
      return {
        status: 'cancelled',
        issues: [
          pipelineIssue('pipeline.cancelled', 'Screening stage cancelled.', { stage: 'screening' }),
        ],
      };
    }
    const result = applyScreening(
      input,
      params as ScreeningParams,
      {
        limits: context.limits,
        cancelled: context.cancelled,
      },
      (event) => context.trace({ kind: 'operation', details: { ...event } }),
    );
    const issues = result.issues.map((issue) => toPipelineIssue(issue));
    return result.status === 'applied'
      ? {
          status: 'accepted',
          value: { kind: 'screening', result: result.result, separation: result.separation },
          issues,
        }
      : { status: result.status, issues };
  },
  validateOutput(output: unknown): StageValidation {
    const record = asRecord(output);
    const inner = record === undefined ? undefined : asRecord(record.result);
    const valid =
      record !== undefined &&
      record.kind === 'screening' &&
      inner !== undefined &&
      inner.status === 'completed' &&
      Array.isArray(inner.rasters) &&
      inner.rasters.length > 0 &&
      asRecord(inner.snapshot) !== undefined;
    return valid
      ? { ok: true, value: output }
      : {
          ok: false,
          issues: [
            toPipelineIssue(
              screeningIssue(
                'screening.screening_failed',
                'Screening output is not a completed raster set.',
                {
                  operation: 'screening',
                },
              ),
              'pipeline.output_invalid',
            ),
          ],
        };
  },
};
