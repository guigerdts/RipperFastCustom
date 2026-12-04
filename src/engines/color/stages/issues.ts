/** Maps Colour Science diagnostics into stage-scoped pipeline issues. */
import { pipelineIssue, type PipelineIssue } from '../../pipeline/contracts/issue';
import type { Issue } from '../contracts/issue';

export function colorIssue(
  issue: Issue,
  operation: string,
  code:
    | 'pipeline.validation_failed'
    | 'pipeline.stage_failed'
    | 'pipeline.output_invalid' = 'pipeline.stage_failed',
): PipelineIssue {
  return pipelineIssue(code, issue.message, {
    offendingValue: issue.context.offendingValue,
    expected: issue.context.expected,
    parameter: issue.context.parameter,
    details: { operation, colorCode: issue.code, ...(issue.context.details ?? {}) },
  });
}
