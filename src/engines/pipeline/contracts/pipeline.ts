/** Public request/result envelope of the pure pipeline core. */
import type { PipelineIssue } from './issue';
import type { PipelineStage, ResourceLimits, StageId, StageTraceEvent } from './stage';

/** Side concerns are injected; the core never reads a clock, host or filesystem. */
export interface PipelineContext {
  readonly cancelled: () => boolean;
  readonly progress: (event: PipelineProgressEvent) => void;
  readonly trace: (event: PipelineTraceEvent) => void;
  readonly limits: ResourceLimits;
}

export interface PipelineProgressEvent {
  readonly stage: StageId;
  readonly fraction: number;
}

export interface PipelineTraceEvent extends StageTraceEvent {
  readonly stage: StageId;
}

export interface PipelineRequest {
  /** Fixed-shape stage map. Optional stages may be absent or `null`. */
  readonly stages: Readonly<Partial<Record<StageId, unknown>>>;
  readonly input: unknown;
  readonly context: PipelineContext;
}

export type StageRegistry = Readonly<Partial<Record<StageId, PipelineStage>>>;

export interface StageRunRecord {
  readonly stage: StageId;
  readonly version: number;
  readonly index: number;
}

export type PipelineState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'validating' }
  | { readonly kind: 'running'; readonly stage: StageId; readonly fraction: number }
  | { readonly kind: 'succeeded'; readonly value: unknown }
  | { readonly kind: 'cancelled'; readonly at: StageId }
  | { readonly kind: 'failed'; readonly at: StageId | null };

export type PipelineResult =
  | {
      readonly status: 'succeeded';
      readonly state: Extract<PipelineState, { kind: 'succeeded' }>;
      readonly value: unknown;
      readonly stages: readonly StageRunRecord[];
      readonly issues: readonly PipelineIssue[];
    }
  | {
      readonly status: 'cancelled';
      readonly state: Extract<PipelineState, { kind: 'cancelled' }>;
      readonly at: StageId;
      readonly stages: readonly StageRunRecord[];
      readonly issues: readonly PipelineIssue[];
    }
  | {
      readonly status: 'failed';
      readonly state: Extract<PipelineState, { kind: 'failed' }>;
      readonly at: StageId | null;
      readonly issues: readonly PipelineIssue[];
    };
