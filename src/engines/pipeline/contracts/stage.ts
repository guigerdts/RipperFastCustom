/**
 * Stage vocabulary for the pure pipeline core.
 *
 * The registry is fixed in code; stages are injected by the caller so the core
 * orchestrates without owning any image, colour or screening algorithm.
 */
import type { JsonValue } from '../../_shared/diagnostics/issue';
import type { PipelineIssue } from './issue';

export const STAGE_IDS = [
  'intake',
  'preparation',
  'color',
  'grading',
  'sharpening',
  'separation',
  'screening',
  'output',
] as const;

export type StageId = (typeof STAGE_IDS)[number];

export const REQUIRED_STAGE_IDS = ['intake', 'separation', 'screening', 'output'] as const;
export const OPTIONAL_STAGE_IDS = ['preparation', 'color', 'grading', 'sharpening'] as const;

export function isStageId(value: unknown): value is StageId {
  return typeof value === 'string' && (STAGE_IDS as readonly string[]).includes(value);
}

/** Resource ceilings for one run. Values are supplied by the caller. */
export interface ResourceLimits {
  readonly maxPixels: number;
  readonly maxMemoryBytes: number;
  readonly maxKernelRadius?: number;
}

/** What a stage estimates it will need. No allocation happens from this value. */
export interface ResourceEstimate {
  readonly pixels: number;
  readonly bytes: number;
  readonly kernelRadius?: number;
}

export type StageValidation =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly issues: readonly PipelineIssue[] };

export type StageOutcome =
  | {
      readonly status: 'accepted';
      readonly value: unknown;
      readonly issues: readonly PipelineIssue[];
    }
  | { readonly status: 'rejected'; readonly issues: readonly PipelineIssue[] }
  | { readonly status: 'cancelled'; readonly issues: readonly PipelineIssue[] };

/** Diagnostic-only event; the pipeline injects the stage identity. */
export interface StageTraceEvent {
  readonly kind: string;
  readonly details?: JsonValue;
}

/**
 * The only channel a stage has to side concerns. It is derived per stage from
 * the injected PipelineContext and never stored globally by the pipeline.
 */
export interface StageContext {
  readonly cancelled: () => boolean;
  readonly progress: (fraction: number) => void;
  readonly limits: ResourceLimits;
  readonly trace: (event: StageTraceEvent) => void;
}

/** Public seam implemented by every injected stage. */
export interface PipelineStage {
  readonly id: StageId;
  readonly version: number;
  readonly requires: readonly StageId[];
  validate(params: unknown): StageValidation;
  estimate(params: unknown, input: unknown): ResourceEstimate;
  run(input: unknown, params: unknown, context: StageContext): StageOutcome;
  validateOutput(output: unknown): StageValidation;
}
