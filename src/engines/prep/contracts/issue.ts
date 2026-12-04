/** Prep-owned diagnostics built from the shared carrier primitives. */
import {
  createSharedIssue,
  type IssueDefinition,
  type SharedIssue,
  type SharedIssueContext,
} from '../../_shared/diagnostics/issue';

export const PREP_ISSUE_REGISTRY = {
  'prep.invalid_params': { severity: 'error', scope: 'prep' },
  'prep.invalid_surface': { severity: 'error', scope: 'prep' },
  'prep.levels_invalid': { severity: 'error', scope: 'prep' },
  'prep.curves_invalid': { severity: 'error', scope: 'prep' },
  'prep.selection_invalid': { severity: 'error', scope: 'prep' },
  'prep.alpha_missing': { severity: 'error', scope: 'prep' },
  'prep.cleanup_invalid': { severity: 'error', scope: 'prep' },
} as const satisfies Record<string, IssueDefinition>;

export type PrepIssueCode = keyof typeof PREP_ISSUE_REGISTRY;

export type PrepIssueContext = SharedIssueContext & {
  readonly operation?: string;
};

export interface PrepIssue extends SharedIssue {
  readonly code: PrepIssueCode;
  readonly context: PrepIssueContext;
}

export function prepIssue(
  code: PrepIssueCode,
  message: string,
  context: PrepIssueContext = {},
): PrepIssue {
  const created = createSharedIssue(PREP_ISSUE_REGISTRY, code, message, context) as PrepIssue;
  // Shared normalization keeps only the intersection of context fields.
  const operation = context.operation;
  return operation === undefined
    ? created
    : { ...created, context: { ...created.context, operation } };
}
