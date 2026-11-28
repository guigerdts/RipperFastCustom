/**
 * Ink coverage contract.
 *
 * Coverage is measured per ink channel, never per process name; a sample declares
 * whether its channel is a process ink or a direct (spot) ink; the engine never
 * infers that from the ink name, so an ink called `black` is classified by the
 * caller, not by a name table.
 *
 * `coverage` is normalised ink area in `[0, 1]`; the report also carries the
 * percentage. Total coverage is the sum over every channel and may exceed 1
 * (100%) because inks overlap; it is never capped.
 */

import type { Issue } from './issue';

export const INK_KINDS = ['process', 'spot'] as const;

export type InkKind = (typeof INK_KINDS)[number];

/** One channel's measured coverage. */
export interface InkCoverageSample {
  /** Stable channel identifier, unique within the job. */
  readonly channelId: string;
  /** Ink identity, for example `cyan` or `spot-orange`. */
  readonly inkName: string;
  readonly kind: InkKind;
  /** Normalised ink area in `[0, 1]`. */
  readonly coverage: number;
}

/** One channel after validation, with its percentage. */
export interface ChannelCoverage {
  readonly channelId: string;
  readonly inkName: string;
  readonly kind: InkKind;
  readonly coverage: number;
  readonly coveragePercent: number;
}

/**
 * Aggregate coverage. `totalCoverage` always equals the sum of the process and
 * spot subtotals this report carries; it is not recomputed from a different
 * accumulation order.
 */
export interface InkCoverageReport {
  readonly channels: readonly ChannelCoverage[];
  readonly processChannelCount: number;
  readonly spotChannelCount: number;
  readonly totalCoverage: number;
  readonly totalCoveragePercent: number;
  readonly processCoverage: number;
  readonly processCoveragePercent: number;
  readonly spotCoverage: number;
  readonly spotCoveragePercent: number;
}

export type InkCoverageResult =
  | {
      readonly status: 'computed';
      readonly report: InkCoverageReport;
      readonly issues: readonly Issue[];
    }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };
