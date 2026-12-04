/**
 * Diagnostics for the color engine.
 *
 * The color engine is a sibling of the halftone engine and must not depend on
 * it: the halftone engine already depends on color, so importing its issue
 * module would invert the dependency and create a cycle. The envelope below
 * therefore mirrors the halftone issue shape — stable code, severity, scope,
 * message, structured context — while the registry is this engine's own
 * vocabulary. A code is declared once; its severity and scope are fixed per
 * code, so the same condition is always reported the same way.
 */

export type IssueSeverity = 'error' | 'warning' | 'info';

export const ISSUE_SCOPES = ['color', 'coverage', 'ink', 'trap'] as const;

export type IssueScope = (typeof ISSUE_SCOPES)[number];

/** A JSON-serialisable value carried as structured diagnostic context. */
export type JsonValue =
  string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

export interface IssueContext {
  /** The value that failed validation, when one exists. */
  readonly offendingValue?: JsonValue;
  /** The constraint that was expected, described for humans. */
  readonly expected?: string;
  /** The ink channel the issue belongs to, when relevant. */
  readonly channel?: string;
  /** The parameter that failed validation, when relevant. */
  readonly parameter?: string;
  /** Additional structured facts about the failure. */
  readonly details?: Readonly<Record<string, JsonValue>>;
}

export interface IssueDefinition {
  readonly severity: IssueSeverity;
  readonly scope: IssueScope;
}

/**
 * Central registry. Errors reject an operation; warnings and info allow a
 * result to complete. The severity of an exceeded hard ink limit is `error`
 * because the limit is a declared constraint; an exceeded advisory total is
 * `warning`.
 */
export const ISSUE_REGISTRY = {
  'color.invalid_value': { severity: 'error', scope: 'color' },
  'color.unknown_space': { severity: 'error', scope: 'color' },
  'color.non_finite_channel': { severity: 'error', scope: 'color' },
  'color.channel_out_of_range': { severity: 'error', scope: 'color' },
  'color.spot_identity_missing': { severity: 'error', scope: 'color' },
  'color.spot_tint_invalid': { severity: 'error', scope: 'color' },
  'color.spot_conversion_unsupported': { severity: 'error', scope: 'color' },
  'color.unsupported_target': { severity: 'error', scope: 'color' },
  'color.gamut_exceeded': { severity: 'warning', scope: 'color' },
  'color.gamut_policy_required': { severity: 'error', scope: 'color' },
  'color.gamut_clipped': { severity: 'warning', scope: 'color' },
  'color.gamut_preserved': { severity: 'warning', scope: 'color' },
  'color.gamut_boundary_normalized': { severity: 'warning', scope: 'color' },
  'color.mono_weights_invalid': { severity: 'error', scope: 'color' },
  'coverage.invalid_input': { severity: 'error', scope: 'coverage' },
  'coverage.invalid_channel': { severity: 'error', scope: 'coverage' },
  'coverage.channel_out_of_range': { severity: 'error', scope: 'coverage' },
  'coverage.duplicate_channel': { severity: 'error', scope: 'coverage' },
  'ink.invalid_limit': { severity: 'error', scope: 'ink' },
  'ink.unknown_limit_channel': { severity: 'error', scope: 'ink' },
  'ink.channel_limit_exceeded': { severity: 'error', scope: 'ink' },
  'ink.total_limit_exceeded': { severity: 'error', scope: 'ink' },
  'ink.total_warning_exceeded': { severity: 'warning', scope: 'ink' },
  'trap.invalid_input': { severity: 'error', scope: 'trap' },
  'trap.degenerate_edge': { severity: 'error', scope: 'trap' },
  'trap.invalid_distance': { severity: 'error', scope: 'trap' },
  'trap.invalid_operation': { severity: 'error', scope: 'trap' },
  'trap.invalid_side': { severity: 'error', scope: 'trap' },
} as const satisfies Record<string, IssueDefinition>;

export type IssueCode = keyof typeof ISSUE_REGISTRY;

export interface Issue {
  readonly code: IssueCode;
  readonly severity: IssueSeverity;
  readonly scope: IssueScope;
  readonly message: string;
  readonly context: IssueContext;
}

/**
 * Converts any value into a JSON-safe value deterministically. Non-finite
 * numbers cannot survive JSON encoding as numbers, so they are preserved as
 * diagnostic text instead of collapsing to `null`.
 */
export function toJsonValue(value: unknown): JsonValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'function' || typeof value === 'symbol') return String(value);
  if (Array.isArray(value)) return value.map((entry) => toJsonValue(entry));

  const record: { [key: string]: JsonValue } = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    record[key] = toJsonValue(entry);
  }
  return record;
}

function normalizeContext(context: IssueContext): IssueContext {
  const normalized: {
    offendingValue?: JsonValue;
    expected?: string;
    channel?: string;
    parameter?: string;
    details?: Readonly<Record<string, JsonValue>>;
  } = {};

  if (context.offendingValue !== undefined) {
    normalized.offendingValue = toJsonValue(context.offendingValue);
  }
  if (context.expected !== undefined) normalized.expected = context.expected;
  if (context.channel !== undefined) normalized.channel = context.channel;
  if (context.parameter !== undefined) normalized.parameter = context.parameter;
  if (context.details !== undefined) {
    const details: { [key: string]: JsonValue } = {};
    for (const [key, entry] of Object.entries(context.details)) {
      details[key] = toJsonValue(entry);
    }
    normalized.details = details;
  }

  return normalized;
}

/**
 * Builds an issue from the registry. Throws when the code is not registered:
 * a module cannot emit a code it did not declare centrally.
 */
export function createIssue(code: IssueCode, message: string, context: IssueContext = {}): Issue {
  const definition = (ISSUE_REGISTRY as Record<string, IssueDefinition | undefined>)[code];
  if (definition === undefined) {
    throw new Error(`Unregistered color issue code: ${String(code)}`);
  }
  return {
    code,
    severity: definition.severity,
    scope: definition.scope,
    message,
    context: normalizeContext(context),
  };
}

/** Any error rejects the operation; warnings and info allow completion. */
export function resolveOutcomeStatus(
  issues: readonly Pick<Issue, 'severity'>[],
): 'rejected' | 'completed' {
  return issues.some((issue) => issue.severity === 'error') ? 'rejected' : 'completed';
}
