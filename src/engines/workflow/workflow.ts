/** Public workflow orchestrator over the eight real pipeline stages. */
import { createRasterSurface } from '../_shared/raster/surface';
import { colorStage } from '../color/stages';
import { gradingStage } from '../grading/stages';
import { runPipeline } from '../pipeline/orchestrator';
import type { StageRegistry } from '../pipeline/contracts/pipeline';
import type { PipelineStage, StageId } from '../pipeline/contracts/stage';
import { preparationStage, intakeStage } from '../prep/stages';
import { separationStage } from '../separation/stages';
import { screeningStage } from '../screening/stages';
import { sharpeningStage } from '../sharpen/stages';
import {
  fromPipelineIssue,
  workflowIssue,
  type OutputValue,
  type WorkflowProgress,
  type WorkflowIssue,
  type WorkflowOperationProgress,
  type WorkflowRequest,
  type WorkflowResult,
} from './contracts';
import { outputStage } from './output';
import { buildPreview } from './preview';
import { createWorkflowSnapshot } from './snapshot';

/**
 * Emits real progress at stage boundaries. Pipeline Core owns the channel but
 * no stage emits on its own; wrapping the injected stages keeps every engine
 * untouched and makes the reported fractions correspond to actual execution.
 */
function withProgress(stage: PipelineStage): PipelineStage {
  return {
    id: stage.id,
    version: stage.version,
    requires: stage.requires,
    validate: (params) => stage.validate(params),
    estimate: (params, input) => stage.estimate(params, input),
    run: (input, params, context) => {
      context.progress(0);
      const outcome = stage.run(input, params, context);
      context.progress(1);
      return outcome;
    },
    validateOutput: (output) => stage.validateOutput(output),
  };
}

const registry: StageRegistry = {
  intake: withProgress(intakeStage),
  preparation: withProgress(preparationStage),
  color: withProgress(colorStage),
  grading: withProgress(gradingStage),
  sharpening: withProgress(sharpeningStage),
  separation: withProgress(separationStage),
  screening: withProgress(screeningStage),
  output: withProgress(outputStage),
};

const OPTIONAL: readonly StageId[] = ['intake', 'preparation', 'color', 'grading', 'sharpening'];
const REQUIRED: readonly StageId[] = ['separation', 'screening', 'output'];

function fail(
  at: StageId | null,
  progress: readonly WorkflowProgress[],
  operations: readonly WorkflowOperationProgress[],
  issues: readonly WorkflowIssue[],
): WorkflowResult {
  return { status: 'failed', at, progress, operations, issues };
}

/** Runs the complete canonical pipeline and derives preview and snapshot from real outputs. */
export function runWorkflow(request: WorkflowRequest): WorkflowResult {
  const progress: WorkflowProgress[] = [];
  const operations: WorkflowOperationProgress[] = [];
  const surface = createRasterSurface(request.input);
  if (!surface.ok) {
    return fail(null, progress, operations, [
      workflowIssue('workflow.invalid_surface', 'Workflow input is not a valid surface.', {
        operation: 'intake',
      }),
    ]);
  }

  const limits = request.context.limits;
  const sampleBytes =
    surface.surface.format === 'u8' ? 1 : surface.surface.format === 'u16' ? 2 : 4;
  const bytes = surface.surface.data.length * sampleBytes;
  if (
    !Number.isFinite(limits.maxPixels) ||
    !Number.isFinite(limits.maxMemoryBytes) ||
    surface.surface.width * surface.surface.height > limits.maxPixels ||
    bytes > limits.maxMemoryBytes
  ) {
    return fail(null, progress, operations, [
      workflowIssue(
        'workflow.limit_exceeded',
        'Workflow resource estimate exceeds the declared limits.',
        { operation: 'resources' },
      ),
    ]);
  }

  const cancelled = request.context.cancelled ?? (() => false);
  if (cancelled()) {
    return {
      status: 'cancelled',
      at: null,
      progress,
      operations,
      issues: [
        workflowIssue('workflow.cancelled', 'Workflow cancelled before execution.', {
          operation: 'workflow',
        }),
      ],
    };
  }

  const params = request.params as Readonly<Record<string, unknown>>;
  const stages: Partial<Record<StageId, unknown>> = {};
  for (const id of OPTIONAL) {
    const value = params[id];
    if (value !== undefined && value !== null) stages[id] = value;
  }
  for (const id of REQUIRED) {
    const value = params[id];
    if (value === undefined || value === null) {
      return fail(null, progress, operations, [
        workflowIssue('workflow.invalid_request', `Required stage ${id} is absent.`, {
          operation: 'workflow',
        }),
      ]);
    }
    stages[id] = value;
  }

  const result = runPipeline(
    {
      input: surface.surface,
      stages,
      context: {
        cancelled,
        limits,
        progress: (event: { stage: StageId; fraction: number }) => {
          progress.push({ stage: event.stage, fraction: event.fraction });
          request.context.progress?.({ stage: event.stage, fraction: event.fraction });
        },
        trace: (event: { stage: StageId; kind: string; details?: unknown }) => {
          if (event.kind === 'operation') {
            const details = event.details as
              { readonly operation?: unknown; readonly fraction?: unknown } | undefined;
            if (
              details !== undefined &&
              typeof details.operation === 'string' &&
              (details.fraction === 0 || details.fraction === 1)
            ) {
              operations.push({
                stage: event.stage,
                operation: details.operation,
                fraction: details.fraction,
              });
            }
          }
          request.context.trace?.({ stage: event.stage, kind: event.kind, details: event.details });
        },
      },
    },
    registry,
  );

  if (result.status !== 'succeeded') {
    return {
      status: result.status,
      at: result.at,
      progress,
      operations,
      issues: result.issues.map(fromPipelineIssue),
    };
  }

  const output = result.value as OutputValue;
  const stageOrder = result.stages.map((record) => record.stage);
  let snapshot;
  try {
    snapshot = createWorkflowSnapshot(params, output, stageOrder);
  } catch (error) {
    return fail('output', progress, operations, [
      workflowIssue('workflow.snapshot_invalid', (error as Error).message, {
        operation: 'snapshot',
        details: { stage: 'output' },
      }),
    ]);
  }

  return {
    status: 'succeeded',
    output,
    preview: buildPreview(request.input, output.separation, output),
    snapshot,
    progress,
    operations,
    stages: stageOrder,
    issues: result.issues.map(fromPipelineIssue),
  };
}
