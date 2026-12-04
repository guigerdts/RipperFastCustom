/** Public workflow and preview contracts. */
import {
  createSharedIssue,
  toJsonValue,
  type IssueDefinition,
  type SharedIssue,
  type SharedIssueContext,
} from '../_shared/diagnostics/issue';
import type { RasterSurface } from '../_shared/raster/surface';
import type { CompletedResult, ResultSnapshot } from '../halftone/contracts/result';
import type { PipelineIssue } from '../pipeline/contracts/issue';
import type { ResourceLimits, StageId } from '../pipeline/contracts/stage';

export const WORKFLOW_STAGE_VERSION = 1;

export interface OutputParams {
  readonly mode: 'preview' | 'production';
  /** Required in preview mode, null in production mode. */
  readonly previewResolution: { readonly width: number; readonly height: number } | null;
}

export interface WorkflowProgress {
  readonly stage: StageId;
  readonly fraction: number;
}

export interface WorkflowOperationProgress {
  readonly stage: StageId;
  readonly operation: string;
  readonly fraction: 0 | 1;
}

export interface WorkflowContext {
  readonly cancelled?: () => boolean;
  readonly progress?: (event: WorkflowProgress) => void;
  readonly trace?: (event: {
    readonly stage: StageId;
    readonly kind: string;
    readonly details?: unknown;
  }) => void;
  readonly limits: ResourceLimits;
}

export interface WorkflowRequest {
  readonly input: unknown;
  readonly params: {
    readonly intake?: unknown;
    readonly preparation?: unknown;
    readonly color?: unknown;
    readonly grading?: unknown;
    readonly sharpening?: unknown;
    readonly separation: unknown;
    readonly screening: unknown;
    readonly output: unknown;
  };
  readonly context: WorkflowContext;
}

export interface OutputValue {
  readonly kind: 'preview' | 'production';
  readonly result: CompletedResult;
  readonly snapshot: ResultSnapshot;
  /** Separation planes passed through for channel previews. */
  readonly separation: unknown;
}

export interface WorkflowSnapshot {
  readonly hash: string;
  readonly configHash: string;
  readonly screeningHash: string;
  readonly verified: boolean;
  readonly stageOrder: readonly StageId[];
}

export const WORKFLOW_ISSUE_REGISTRY = {
  'workflow.invalid_params': { severity: 'error', scope: 'workflow' },
  'workflow.invalid_request': { severity: 'error', scope: 'workflow' },
  'workflow.invalid_surface': { severity: 'error', scope: 'workflow' },
  'workflow.output_invalid': { severity: 'error', scope: 'workflow' },
  'workflow.production_not_accepted': { severity: 'error', scope: 'workflow' },
  'workflow.snapshot_invalid': { severity: 'error', scope: 'workflow' },
  'workflow.limit_exceeded': { severity: 'error', scope: 'workflow' },
  'workflow.cancelled': { severity: 'info', scope: 'workflow' },
  'workflow.stage_failed': { severity: 'error', scope: 'workflow' },
} as const satisfies Record<string, IssueDefinition>;

export type WorkflowIssueCode = keyof typeof WORKFLOW_ISSUE_REGISTRY;
export type WorkflowIssueContext = SharedIssueContext & { readonly operation?: string };

export interface WorkflowIssue extends SharedIssue {
  readonly code: WorkflowIssueCode;
  readonly context: WorkflowIssueContext;
}

export function workflowIssue(
  code: WorkflowIssueCode,
  message: string,
  context: WorkflowIssueContext = {},
): WorkflowIssue {
  const created = createSharedIssue(
    WORKFLOW_ISSUE_REGISTRY,
    code,
    message,
    context,
  ) as WorkflowIssue;
  const operation = context.operation;
  if (operation === undefined) return created;
  return {
    ...created,
    context: {
      ...created.context,
      operation,
      details: { ...(created.context.details ?? {}), operation },
    },
  };
}

export function fromPipelineIssue(issue: PipelineIssue): WorkflowIssue {
  return workflowIssue('workflow.stage_failed', issue.message, {
    offendingValue: issue.context.offendingValue,
    expected: issue.context.expected,
    parameter: issue.context.parameter,
    details: {
      operation: typeof issue.context.stage === 'string' ? issue.context.stage : 'pipeline',
      stage: issue.context.stage ?? null,
      pipelineCode: issue.code,
      ...(issue.context.details ?? {}),
    },
  });
}

export type WorkflowResult =
  | {
      readonly status: 'succeeded';
      readonly output: OutputValue;
      readonly preview: unknown;
      readonly snapshot: WorkflowSnapshot;
      readonly progress: readonly WorkflowProgress[];
      readonly operations: readonly WorkflowOperationProgress[];
      readonly stages: readonly StageId[];
      readonly issues: readonly WorkflowIssue[];
    }
  | {
      readonly status: 'cancelled' | 'failed';
      readonly at: StageId | null;
      readonly progress: readonly WorkflowProgress[];
      readonly operations: readonly WorkflowOperationProgress[];
      readonly issues: readonly WorkflowIssue[];
    };

export function isRasterSurface(value: unknown): value is RasterSurface {
  const record = value as { readonly width?: unknown; readonly height?: unknown } | null;
  return (
    record !== null &&
    typeof record === 'object' &&
    typeof record.width === 'number' &&
    typeof record.height === 'number'
  );
}

export function serialisable(value: unknown): unknown {
  return toJsonValue(value);
}
