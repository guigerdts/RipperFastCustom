/**
 * Pipeline diagnostics. The carrier primitives come from `_shared`; this
 * engine owns only its own code vocabulary, like every other engine.
 */
import {
  createSharedIssue,
  resolveOutcomeStatus,
  type IssueDefinition,
  type SharedIssueContext,
  type SharedIssue,
} from '../../_shared/diagnostics/issue';
import type { StageId } from './stage';

export const PIPELINE_ISSUE_REGISTRY = {
  'pipeline.invalid_request': { severity: 'error', scope: 'pipeline' },
  'pipeline.unknown_stage': { severity: 'error', scope: 'pipeline' },
  'pipeline.unregistered_stage': { severity: 'error', scope: 'pipeline' },
  'pipeline.missing_stage': { severity: 'error', scope: 'pipeline' },
  'pipeline.stage_requires': { severity: 'error', scope: 'pipeline' },
  'pipeline.validation_failed': { severity: 'error', scope: 'pipeline' },
  'pipeline.limit_exceeded': { severity: 'error', scope: 'pipeline' },
  'pipeline.stage_failed': { severity: 'error', scope: 'pipeline' },
  'pipeline.output_invalid': { severity: 'error', scope: 'pipeline' },
  'pipeline.cancelled': { severity: 'info', scope: 'pipeline' },
} as const satisfies Record<string, IssueDefinition>;

export type PipelineIssueCode = keyof typeof PIPELINE_ISSUE_REGISTRY;

export type PipelineIssueContext = SharedIssueContext & {
  readonly stage?: StageId;
};

export interface PipelineIssue extends SharedIssue {
  readonly code: PipelineIssueCode;
  readonly context: PipelineIssueContext;
}

export function pipelineIssue(
  code: PipelineIssueCode,
  message: string,
  context: PipelineIssueContext = {},
): PipelineIssue {
  const created = createSharedIssue(
    PIPELINE_ISSUE_REGISTRY,
    code,
    message,
    context,
  ) as PipelineIssue;
  // Shared normalization intentionally keeps only the intersection of context
  // fields; the stage discriminator is reattached here, not dropped.
  const stage = context.stage;
  return stage === undefined ? created : { ...created, context: { ...created.context, stage } };
}

export function hasPipelineError(issues: readonly PipelineIssue[]): boolean {
  return resolveOutcomeStatus(issues) === 'rejected';
}
