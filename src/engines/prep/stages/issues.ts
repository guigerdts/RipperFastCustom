/** Maps prep diagnostics into the pipeline's issue vocabulary without losing context. */
import { pipelineIssue, type PipelineIssue } from '../../pipeline/contracts/issue';
import type { PrepIssue } from '../contracts/issue';

export function toPipelineIssues(
  issues: readonly PrepIssue[],
  code: 'pipeline.validation_failed' | 'pipeline.stage_failed' | 'pipeline.output_invalid',
): readonly PipelineIssue[] {
  return issues.map((issue) =>
    pipelineIssue(code, issue.message, {
      offendingValue: issue.context.offendingValue,
      expected: issue.context.expected,
      parameter: issue.context.parameter,
      details: {
        prepCode: issue.code,
        operation: issue.context.operation ?? 'preparation',
        ...(issue.context.details ?? {}),
      },
    }),
  );
}
