/** Sharpening configuration and diagnostics contracts. */
import {
  createSharedIssue,
  type IssueDefinition,
  type SharedIssue,
  type SharedIssueContext,
} from '../_shared/diagnostics/issue';
import { asRecord, isFiniteNumber } from '../_shared/numeric/guards';
import type { SurfaceColorSpace } from '../color/adapters/surface';

/**
 * Resource guard on the Gaussian window, in pixels. Not a physical resolution
 * claim: it bounds the number of taps allocated per blur pass.
 */
export const MAX_SHARPEN_RADIUS_PX = 32;

export interface SharpenParams {
  /** Encoding of the incoming RGB samples. Never inferred. */
  readonly sourceSpace: SurfaceColorSpace;
  /** Encoding written to the destination surface. */
  readonly targetSpace: SurfaceColorSpace;
  /** Scalar amount of the unsharp detail. Zero is a byte-identical no-op. */
  readonly amount: number;
  /** Gaussian half-window in pixels; sigma is `radiusPx / 2`. */
  readonly radiusPx: number;
  /** Minimum absolute linear detail before any sharpening is applied. */
  readonly threshold: number;
  /** Attenuation of sharpening on strong luminance gradients, in [0,1]. */
  readonly edgeProtection: number;
  /** Allowed overshoot beyond the local linear min/max, in [0,1]. */
  readonly haloLimit: number;
  /** Softens detail near the threshold instead of a hard cut. */
  readonly noiseProtection: boolean;
}

export const SHARPENING_ISSUE_REGISTRY = {
  'sharpening.invalid_params': { severity: 'error', scope: 'sharpening' },
  'sharpening.invalid_surface': { severity: 'error', scope: 'sharpening' },
  'sharpening.limit_exceeded': { severity: 'error', scope: 'sharpening' },
  'sharpening.invalid_radius': { severity: 'error', scope: 'sharpening' },
  'sharpening.halo_out_of_range': { severity: 'error', scope: 'sharpening' },
} as const satisfies Record<string, IssueDefinition>;

export type SharpeningIssueCode = keyof typeof SHARPENING_ISSUE_REGISTRY;
export type SharpeningIssueContext = SharedIssueContext & { readonly operation?: string };

export interface SharpeningIssue extends SharedIssue {
  readonly code: SharpeningIssueCode;
  readonly context: SharpeningIssueContext;
}

export function sharpeningIssue(
  code: SharpeningIssueCode,
  message: string,
  context: SharpeningIssueContext = {},
): SharpeningIssue {
  const created = createSharedIssue(
    SHARPENING_ISSUE_REGISTRY,
    code,
    message,
    context,
  ) as SharpeningIssue;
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

export type ParsedSharpening =
  { ok: true; value: SharpenParams } | { ok: false; issues: readonly SharpeningIssue[] };

function invalid(
  message: string,
  operation: string,
  code: SharpeningIssueCode = 'sharpening.invalid_params',
): SharpeningIssue {
  return sharpeningIssue(code, message, { operation });
}

function inUnitRange(value: unknown): boolean {
  return isFiniteNumber(value) && value >= 0 && value <= 1;
}

/** Validates every control explicitly; no value is coerced, defaulted or clipped. */
export function parseSharpenParams(value: unknown): ParsedSharpening {
  const record = asRecord(value);
  if (record === undefined) {
    return { ok: false, issues: [invalid('Sharpening params must be an object.', 'sharpening')] };
  }
  const issues: SharpeningIssue[] = [];

  if (record.sourceSpace !== 'srgb' && record.sourceSpace !== 'rgb-linear') {
    issues.push(invalid('sourceSpace must be srgb or rgb-linear.', 'space'));
  }
  if (record.targetSpace !== 'srgb' && record.targetSpace !== 'rgb-linear') {
    issues.push(invalid('targetSpace must be srgb or rgb-linear.', 'space'));
  }
  if (!isFiniteNumber(record.amount) || record.amount < 0) {
    issues.push(invalid('Amount must be a finite number >= 0.', 'amount'));
  }
  if (
    !isFiniteNumber(record.radiusPx) ||
    record.radiusPx <= 0 ||
    record.radiusPx > MAX_SHARPEN_RADIUS_PX
  ) {
    issues.push(
      invalid(
        `radiusPx must be a finite number in (0, ${MAX_SHARPEN_RADIUS_PX}].`,
        'radius',
        'sharpening.invalid_radius',
      ),
    );
  }
  if (!inUnitRange(record.threshold)) {
    issues.push(invalid('Threshold must be a finite number in [0,1].', 'threshold'));
  }
  if (!inUnitRange(record.edgeProtection)) {
    issues.push(invalid('edgeProtection must be a finite number in [0,1].', 'edgeProtection'));
  }
  if (!inUnitRange(record.haloLimit)) {
    issues.push(
      invalid(
        'haloLimit must be a finite number in [0,1].',
        'haloLimit',
        'sharpening.halo_out_of_range',
      ),
    );
  }
  if (typeof record.noiseProtection !== 'boolean') {
    issues.push(invalid('noiseProtection must be a boolean.', 'noiseProtection'));
  }

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: {
      sourceSpace: record.sourceSpace,
      targetSpace: record.targetSpace,
      amount: record.amount,
      radiusPx: record.radiusPx,
      threshold: record.threshold,
      edgeProtection: record.edgeProtection,
      haloLimit: record.haloLimit,
      noiseProtection: record.noiseProtection,
    } as SharpenParams,
  };
}
