/**
 * Shared diagnostic primitives.
 *
 * This module deliberately owns NO issue registry and NO domain codes: each
 * engine keeps its own `ISSUE_REGISTRY`, its own scopes and its own vocabulary.
 * Only the literal copy-paste carrier shapes live here, so no engine imports
 * another engine to obtain them and no dependency cycle can form.
 */

export type IssueSeverity = 'error' | 'warning' | 'info';

/** A JSON-serialisable value carried as structured diagnostic context. */
export type JsonValue =
  string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/**
 * The intersection of every engine's `IssueContext`. Domain-specific extra
 * fields (`channel`, `profileField`) stay on the engine side.
 */
export interface SharedIssueContext {
  readonly offendingValue?: JsonValue;
  readonly expected?: string;
  readonly parameter?: string;
  readonly details?: Readonly<Record<string, JsonValue>>;
}

/** The part of an issue definition the shared factory needs to know. */
export interface IssueDefinition {
  readonly severity: IssueSeverity;
  readonly scope: string;
}

export interface SharedIssue {
  readonly code: string;
  readonly severity: IssueSeverity;
  readonly scope: string;
  readonly message: string;
  readonly context: SharedIssueContext;
}

/** Non-finite numbers become text so diagnostic context never becomes `null`. */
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

function normalizeContext(context: SharedIssueContext): SharedIssueContext {
  const normalized: {
    offendingValue?: JsonValue;
    expected?: string;
    parameter?: string;
    details?: Readonly<Record<string, JsonValue>>;
  } = {};

  if (context.offendingValue !== undefined) {
    normalized.offendingValue = toJsonValue(context.offendingValue);
  }
  if (context.expected !== undefined) normalized.expected = context.expected;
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
 * Builds an issue from a caller-owned registry. An unregistered code throws:
 * a module cannot emit a code it did not declare itself.
 */
export function createSharedIssue<Code extends string>(
  registry: Readonly<Record<Code, IssueDefinition>>,
  code: Code,
  message: string,
  context: SharedIssueContext = {},
): SharedIssue & { readonly code: Code } {
  const definition: IssueDefinition | undefined = registry[code];
  if (definition === undefined) {
    throw new Error(`Unregistered issue code: ${String(code)}`);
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
  issues: readonly Pick<SharedIssue, 'severity'>[],
): 'rejected' | 'completed' {
  return issues.some((issue) => issue.severity === 'error') ? 'rejected' : 'completed';
}
