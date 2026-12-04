/** Output stage: production acceptance or explicitly diagnostic preview. */
import { asRecord, isFiniteNumber } from '../_shared/numeric/guards';
import type { Issue } from '../halftone/contracts/issue';
import type { ScreeningResult } from '../halftone/contracts/result';
import { verifySnapshot } from '../halftone/snapshot';
import { acceptForProduction } from '../halftone/contracts/output';
import { pipelineIssue, type PipelineIssue } from '../pipeline/contracts/issue';
import type {
  PipelineStage,
  ResourceEstimate,
  StageOutcome,
  StageValidation,
} from '../pipeline/contracts/stage';
import { workflowIssue, type OutputParams, type WorkflowIssue } from './contracts';

export type ParsedOutput =
  { ok: true; value: OutputParams } | { ok: false; issues: readonly WorkflowIssue[] };

function invalid(message: string, operation = 'output'): WorkflowIssue {
  return workflowIssue('workflow.invalid_params', message, { operation });
}

export function parseOutputParams(value: unknown): ParsedOutput {
  const record = asRecord(value);
  if (record === undefined)
    return { ok: false, issues: [invalid('Output params must be an object.')] };
  if (record.mode !== 'preview' && record.mode !== 'production') {
    return { ok: false, issues: [invalid('mode must be preview or production.')] };
  }
  if (record.mode === 'preview') {
    const resolution = asRecord(record.previewResolution);
    if (
      resolution === undefined ||
      !isFiniteNumber(resolution.width) ||
      !isFiniteNumber(resolution.height) ||
      !Number.isSafeInteger(resolution.width) ||
      !Number.isSafeInteger(resolution.height) ||
      resolution.width <= 0 ||
      resolution.height <= 0
    ) {
      return {
        ok: false,
        issues: [invalid('Preview requires positive integer width and height.')],
      };
    }
    return {
      ok: true,
      value: {
        mode: 'preview',
        previewResolution: { width: resolution.width, height: resolution.height },
      },
    };
  }
  if (record.previewResolution !== undefined && record.previewResolution !== null) {
    return {
      ok: false,
      issues: [invalid('Production mode must not declare a previewResolution.')],
    };
  }
  return { ok: true, value: { mode: 'production', previewResolution: null } };
}

function fromHalftoneIssue(issue: Issue, operation: string): PipelineIssue {
  return pipelineIssue('pipeline.stage_failed', issue.message, {
    offendingValue: issue.context.offendingValue,
    expected: issue.context.expected,
    parameter: issue.context.parameter,
    details: { operation, halftoneCode: issue.code, ...(issue.context.details ?? {}) },
    stage: 'output',
  });
}

function completed(value: unknown): boolean {
  const wrapper = asRecord(value);
  const record = wrapper === undefined ? undefined : asRecord(wrapper.result);
  return (
    wrapper !== undefined &&
    wrapper.kind === 'screening' &&
    record !== undefined &&
    record.status === 'completed' &&
    Array.isArray(record.rasters) &&
    asRecord(record.snapshot) !== undefined
  );
}

function innerResult(value: unknown): ScreeningResult {
  return asRecord(value)?.result as ScreeningResult;
}

export const outputStage: PipelineStage = {
  id: 'output',
  version: 1,
  requires: ['screening'],
  validate(params: unknown): StageValidation {
    const parsed = parseOutputParams(params);
    if (!parsed.ok) {
      return {
        ok: false,
        issues: parsed.issues.map((issue) =>
          pipelineIssue('pipeline.validation_failed', issue.message, {
            details: { operation: issue.context.operation ?? 'output' },
            stage: 'output',
          }),
        ),
      };
    }
    return { ok: true, value: parsed.value };
  },
  estimate(): ResourceEstimate {
    return { pixels: 0, bytes: 0 };
  },
  run(input: unknown, params: unknown, context): StageOutcome {
    if (context.cancelled()) {
      return {
        status: 'cancelled',
        issues: [
          pipelineIssue('pipeline.cancelled', 'Output stage cancelled.', { stage: 'output' }),
        ],
      };
    }
    context.trace({ kind: 'operation', details: { operation: 'output-validate', fraction: 0 } });
    if (!completed(input)) {
      return {
        status: 'rejected',
        issues: [
          pipelineIssue('pipeline.stage_failed', 'Output needs a completed screening result.', {
            stage: 'output',
          }),
        ],
      };
    }
    const result = innerResult(input);
    if (result.status !== 'completed') {
      return {
        status: 'rejected',
        issues: [
          pipelineIssue('pipeline.stage_failed', 'Output needs a completed screening result.', {
            stage: 'output',
          }),
        ],
      };
    }
    const verified = verifySnapshot(result.snapshot);
    if (!verified.ok) {
      return {
        status: 'rejected',
        issues: verified.issues.map((issue) => fromHalftoneIssue(issue, 'snapshot')),
      };
    }
    const parsed = parseOutputParams(params);
    if (!parsed.ok) {
      return {
        status: 'rejected',
        issues: parsed.issues.map((issue) =>
          pipelineIssue('pipeline.stage_failed', issue.message, { stage: 'output' }),
        ),
      };
    }

    context.trace({ kind: 'operation', details: { operation: 'output-validate', fraction: 1 } });
    context.trace({
      kind: 'operation',
      details: {
        operation:
          parsed.value.mode === 'production' ? 'production-acceptance' : 'preview-packaging',
        fraction: 0,
      },
    });
    if (parsed.value.mode === 'production') {
      const acceptance = acceptForProduction(result);
      if (!acceptance.accepted) {
        return {
          status: 'rejected',
          issues: acceptance.issues.map((issue) => fromHalftoneIssue(issue, 'output')),
        };
      }
      context.trace({
        kind: 'operation',
        details: { operation: 'production-acceptance', fraction: 1 },
      });
      return {
        status: 'accepted',
        value: {
          kind: 'production',
          result,
          snapshot: result.snapshot,
          separation: asRecord(input)?.separation ?? null,
        },
        issues: [],
      };
    }

    const { width, height } = parsed.value.previewResolution!;
    if (width > result.snapshot.canvas.width || height > result.snapshot.canvas.height) {
      return {
        status: 'rejected',
        issues: [
          pipelineIssue(
            'pipeline.stage_failed',
            'Preview resolution exceeds the production canvas.',
            { stage: 'output' },
          ),
        ],
      };
    }
    context.trace({ kind: 'operation', details: { operation: 'preview-packaging', fraction: 1 } });
    return {
      status: 'accepted',
      value: {
        kind: 'preview',
        result,
        snapshot: result.snapshot,
        separation: asRecord(input)?.separation ?? null,
      },
      issues: [],
    };
  },
  validateOutput(output: unknown): StageValidation {
    const record = asRecord(output);
    const inner = record === undefined ? undefined : asRecord(record.result);
    const valid =
      record !== undefined &&
      (record.kind === 'preview' || record.kind === 'production') &&
      inner !== undefined &&
      inner.status === 'completed' &&
      Array.isArray(inner.rasters) &&
      asRecord(inner.snapshot) !== undefined;
    return valid
      ? { ok: true, value: output }
      : {
          ok: false,
          issues: [
            pipelineIssue(
              'pipeline.output_invalid',
              'Output value is not a usable workflow result.',
              { stage: 'output' },
            ),
          ],
        };
  },
};
