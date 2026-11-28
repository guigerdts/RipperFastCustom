/**
 * Ink limit and total-area-coverage contract.
 *
 * Limits are supplied by the caller. v1 declares no universal values: with no
 * declaration the evaluation completes with no diagnostics. A hard limit is a
 * declared constraint, so exceeding it is an `error`; an advisory total is a
 * `warning`. Comparisons are strict (`coverage > limit`), so a value exactly at
 * the limit passes.
 */

import type { Issue } from './issue';

/**
 * Explicit limits for one job. Every field is optional; a missing field means
 * that limit was not declared, not that it is zero. `totalMax` and
 * `totalWarning` are normalised coverage sums and may exceed 1, because inks
 * overlap. `channelMax` values are per-channel coverage in `[0, 1]`.
 */
export interface InkLimitDeclaration {
  /** Hard per-channel maxima keyed by channel id. Exceeding one is an error. */
  readonly channelMax?: Readonly<Record<string, number>> | null;
  /** Hard total-coverage maximum. Exceeding it is an error. */
  readonly totalMax?: number | null;
  /** Advisory total-coverage maximum. Exceeding it is a warning. */
  readonly totalWarning?: number | null;
}

export interface ChannelLimitCheck {
  readonly channelId: string;
  readonly inkName: string;
  readonly coverage: number;
  readonly limit: number;
  readonly exceeded: boolean;
}

export interface TotalCoverageCheck {
  readonly coverage: number;
  readonly max: number | null;
  readonly warning: number | null;
  readonly exceeded: boolean;
  /** True only when the advisory limit is exceeded and the hard limit is not. */
  readonly warningExceeded: boolean;
}

export interface InkLimitEvaluation {
  readonly channels: readonly ChannelLimitCheck[];
  readonly total: TotalCoverageCheck;
}

/**
 * `completed` means the evaluation ran and no hard limit was exceeded;
 * warnings, if any, are in `issues`. `violated` means the evaluation ran and a
 * declared hard limit was exceeded, so `issues` contains an error. `rejected`
 * means the declaration itself was invalid and nothing was evaluated. Exceeding
 * a valid hard limit is therefore a valid result about a non-producible job,
 * not an invalid input.
 */
export type InkLimitResult =
  | {
      readonly status: 'completed' | 'violated';
      readonly evaluation: InkLimitEvaluation;
      readonly issues: readonly Issue[];
    }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };
