/** Grading configuration and diagnostics contracts. */
import {
  createSharedIssue,
  type IssueDefinition,
  type SharedIssueContext,
  type SharedIssue,
} from '../_shared/diagnostics/issue';
import { asRecord, isFiniteNumber } from '../_shared/numeric/guards';
import type { SurfaceColorSpace } from '../color/adapters/surface';
import { validateColorValue } from '../color/validation';
import { normaliseGradient, type GradientDefinition } from './gradient';

export type { GradientDefinition, GradientInterpolation, GradientStop } from './gradient';

export interface ToneParams {
  readonly lift: number;
  readonly gamma: number;
  readonly gain: number;
}

export interface GradingCurvePoint {
  readonly x: number;
  readonly y: number;
}

export interface GradingParams {
  readonly sourceSpace: SurfaceColorSpace;
  readonly targetSpace: SurfaceColorSpace;
  readonly tone: ToneParams | null;
  readonly curves: readonly GradingCurvePoint[] | null;
  readonly gradient: GradientDefinition | null;
}

export const GRADING_ISSUE_REGISTRY = {
  'grading.invalid_params': { severity: 'error', scope: 'grading' },
  'grading.invalid_surface': { severity: 'error', scope: 'grading' },
  'grading.limit_exceeded': { severity: 'error', scope: 'grading' },
  'grading.stop_invalid': { severity: 'error', scope: 'grading' },
  'grading.out_of_gamut': { severity: 'error', scope: 'grading' },
} as const satisfies Record<string, IssueDefinition>;

export type GradingIssueCode = keyof typeof GRADING_ISSUE_REGISTRY;
export type GradingIssueContext = SharedIssueContext & { readonly operation?: string };

export interface GradingIssue extends SharedIssue {
  readonly code: GradingIssueCode;
  readonly context: GradingIssueContext;
}

export function gradingIssue(
  code: GradingIssueCode,
  message: string,
  context: GradingIssueContext = {},
): GradingIssue {
  const created = createSharedIssue(GRADING_ISSUE_REGISTRY, code, message, context) as GradingIssue;
  const operation = context.operation;
  return operation === undefined
    ? created
    : { ...created, context: { ...created.context, operation } };
}

export type ParsedGrading =
  { ok: true; value: GradingParams } | { ok: false; issues: readonly GradingIssue[] };

function invalid(message: string, operation: string): GradingIssue {
  return gradingIssue('grading.invalid_params', message, { operation });
}

function parseTone(
  value: unknown,
): { ok: true; value: ToneParams } | { ok: false; issues: readonly GradingIssue[] } {
  const record = asRecord(value);
  const { lift, gamma, gain } = record ?? {};
  if (!isFiniteNumber(lift) || lift < 0 || lift > 1) {
    return { ok: false, issues: [invalid('Tone lift must be finite in [0,1].', 'tone')] };
  }
  if (!isFiniteNumber(gamma) || gamma <= 0) {
    return { ok: false, issues: [invalid('Tone gamma must be finite and positive.', 'tone')] };
  }
  if (!isFiniteNumber(gain) || gain < 0) {
    return { ok: false, issues: [invalid('Tone gain must be finite and non-negative.', 'tone')] };
  }
  return { ok: true, value: { lift, gamma, gain } };
}

function parseCurve(
  value: unknown,
):
  | { ok: true; value: readonly GradingCurvePoint[] }
  | { ok: false; issues: readonly GradingIssue[] } {
  if (!Array.isArray(value) || value.length < 2) {
    return { ok: false, issues: [invalid('Grading curves need at least two points.', 'curves')] };
  }
  const points: GradingCurvePoint[] = [];
  for (const raw of value) {
    const record = asRecord(raw);
    const x = record?.x;
    const y = record?.y;
    if (!isFiniteNumber(x) || !isFiniteNumber(y) || x < 0 || x > 1 || y < 0 || y > 1) {
      return {
        ok: false,
        issues: [invalid('Grading curve points must be finite in [0,1].', 'curves')],
      };
    }
    points.push({ x, y });
  }
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    if (
      previous === undefined ||
      current === undefined ||
      current.x <= previous.x ||
      current.y < previous.y
    ) {
      return {
        ok: false,
        issues: [invalid('Grading curve must increase in x and be non-decreasing in y.', 'curves')],
      };
    }
  }
  return { ok: true, value: points };
}

/** Validates a full grading configuration, normalising the gradient once. */
export function parseGradingParams(value: unknown): ParsedGrading {
  const record = asRecord(value);
  if (record === undefined)
    return { ok: false, issues: [invalid('Grading params must be an object.', 'grading')] };
  const issues: GradingIssue[] = [];

  const sourceSpace = record.sourceSpace;
  const targetSpace = record.targetSpace;
  if (sourceSpace !== 'srgb' && sourceSpace !== 'rgb-linear')
    issues.push(invalid('sourceSpace must be srgb or rgb-linear.', 'grading'));
  if (targetSpace !== 'srgb' && targetSpace !== 'rgb-linear')
    issues.push(invalid('targetSpace must be srgb or rgb-linear.', 'grading'));

  let tone: ToneParams | null = null;
  if (record.tone !== undefined && record.tone !== null) {
    const parsed = parseTone(record.tone);
    if (!parsed.ok) issues.push(...parsed.issues);
    else tone = parsed.value;
  }

  let curves: readonly GradingCurvePoint[] | null = null;
  if (record.curves !== undefined && record.curves !== null) {
    const parsed = parseCurve(record.curves);
    if (!parsed.ok) issues.push(...parsed.issues);
    else curves = parsed.value;
  }

  let gradient: GradientDefinition | null = null;
  if (record.gradient !== undefined && record.gradient !== null) {
    const gradientRecord = asRecord(record.gradient);
    const stopsRaw = gradientRecord?.stops;
    if (!Array.isArray(stopsRaw)) {
      issues.push(
        gradingIssue('grading.stop_invalid', 'A gradient needs an explicit stop list.', {
          operation: 'gradient',
        }),
      );
    } else {
      const interpolation = gradientRecord?.interpolation;
      if (interpolation !== 'srgb' && interpolation !== 'linear-rgb' && interpolation !== 'lab') {
        issues.push(invalid('Interpolation must be srgb, linear-rgb or lab.', 'gradient'));
      } else {
        const resolution = gradientRecord?.resolution ?? 256;
        if (
          !isFiniteNumber(resolution) ||
          !Number.isInteger(resolution) ||
          resolution < 2 ||
          resolution > 65536
        ) {
          issues.push(invalid('Gradient resolution must be an integer in [2,65536].', 'gradient'));
        } else {
          try {
            const stops = normaliseGradient({ stops: stopsRaw, interpolation });
            for (const stop of stops) {
              const colorIssues = validateColorValue(stop.color);
              if (colorIssues.length > 0) {
                issues.push(
                  gradingIssue(
                    'grading.stop_invalid',
                    colorIssues[0]?.message ?? 'Invalid stop colour.',
                    { operation: 'gradient' },
                  ),
                );
                break;
              }
            }
            gradient = { stops, interpolation, resolution };
          } catch (error) {
            issues.push(
              gradingIssue('grading.stop_invalid', (error as Error).message, {
                operation: 'gradient',
              }),
            );
          }
        }
      }
    }
  }

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: {
      sourceSpace: sourceSpace as SurfaceColorSpace,
      targetSpace: targetSpace as SurfaceColorSpace,
      tone,
      curves,
      gradient,
    },
  };
}
