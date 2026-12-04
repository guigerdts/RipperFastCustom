/** Maps Grading diagnostics into stage-scoped pipeline issues. */
import { pipelineIssue, type PipelineIssue } from '../../pipeline/contracts/issue';
import type { GradingIssue } from '../contracts';

export function toPipelineIssue(
  issue: GradingIssue,
  code:
    | 'pipeline.validation_failed'
    | 'pipeline.stage_failed'
    | 'pipeline.output_invalid' = 'pipeline.stage_failed',
): PipelineIssue {
  return pipelineIssue(code, issue.message, {
    offendingValue: issue.context.offendingValue,
    expected: issue.context.expected,
    parameter: issue.context.parameter,
    details: {
      operation: issue.context.operation ?? 'grading',
      gradingCode: issue.code,
      ...(issue.context.details ?? {}),
    },
    stage: 'grading',
  });
}
