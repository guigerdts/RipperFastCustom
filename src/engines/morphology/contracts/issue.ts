/**
 * Diagnostics for the morphology engine.
 *
 * The morphology engine is a sibling of the color and halftone engines and must
 * not depend on either: importing their issue modules would create a cycle once
 * they depend on morphology. The envelope below mirrors the same shape — stable
 * code, fixed severity and scope, structured context — with its own registry.
 * An unregistered code cannot be emitted: `createIssue` throws instead.
 */

export type IssueSeverity = 'error' | 'warning' | 'info';

export const ISSUE_SCOPES = ['mask', 'kernel', 'operation', 'stroke'] as const;

export type IssueScope = (typeof ISSUE_SCOPES)[number];

/** A JSON-serialisable value carried as structured diagnostic context. */
export type JsonValue =
  string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

export interface IssueContext {
  /** The value that failed validation, when one exists. */
  readonly offendingValue?: JsonValue;
  /** The constraint that was expected, described for humans. */
  readonly expected?: string;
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
 * Every v1 diagnostic is blocking: a morphology operation either produces a
 * complete plane or produces none. Warnings are reserved for future stages that
 * can degrade honestly; none are declared here.
 */
export const ISSUE_REGISTRY = {
  'mask.invalid_dimensions': { severity: 'error', scope: 'mask' },
  'mask.invalid_data': { severity: 'error', scope: 'mask' },
  'mask.invalid_data_length': { severity: 'error', scope: 'mask' },
  'kernel.invalid_offsets': { severity: 'error', scope: 'kernel' },
  'kernel.empty': { severity: 'error', scope: 'kernel' },
  'operation.invalid_boundary': { severity: 'error', scope: 'operation' },
  'operation.kernel_without_origin': { severity: 'error', scope: 'operation' },
  'stroke.invalid_radius': { severity: 'error', scope: 'stroke' },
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
  if (value instanceof Uint8Array) return Array.from(value);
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

/** Builds an issue from the registry. */
export function createIssue(code: IssueCode, message: string, context: IssueContext = {}): Issue {
  const definition = (ISSUE_REGISTRY as Record<string, IssueDefinition | undefined>)[code];
  if (definition === undefined) {
    throw new Error(`Unregistered morphology issue code: ${String(code)}`);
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
