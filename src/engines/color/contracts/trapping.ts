/**
 * Trapping geometry contract.
 *
 * v1 covers one exact, pure operation: moving a straight ink boundary by a
 * signed distance along its normal. It is the geometric core of a trap, not a
 * trapping system. There is no polygon offsetting, no join construction, no
 * rasterisation and no pixel manipulation; those need geometry the project
 * does not model yet.
 *
 * Conventions, all explicit:
 *
 * - Coordinates and `distance` share one unit. The engine performs no unit
 *   conversion; the caller is responsible for using the same unit.
 * - The edge is directed `from -> to`. `left` is 90 degrees counter-clockwise
 *   from that direction in a right-handed coordinate system. A caller whose
 *   y axis points down must account for it when choosing `inkSide`.
 * - `inkSide` names the side of the edge that owns the ink.
 * - `expand` grows that ink: the boundary moves away from it. `choke` shrinks
 *   it: the boundary moves into it. `signedDistance` is positive for expansion
 *   and negative for choke, measured along `normal`.
 * - `normal` points away from the declared ink side, so a positive
 *   `signedDistance` always moves outward.
 */

import type { Issue } from './issue';

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export const TRAP_OPERATIONS = ['expand', 'choke'] as const;

export type TrapOperation = (typeof TRAP_OPERATIONS)[number];

export const TRAP_SIDES = ['left', 'right'] as const;

export type TrapSide = (typeof TRAP_SIDES)[number];

export interface TrapParameters {
  readonly operation: TrapOperation;
  /** Side of `from -> to` that owns the ink. */
  readonly inkSide: TrapSide;
  /** Non-negative distance in the same unit as the coordinates. */
  readonly distance: number;
}

export interface TrapEdge {
  readonly from: Point2D;
  readonly to: Point2D;
  readonly parameters: TrapParameters;
}

/** The offset edge plus the exact values used to compute it. */
export interface TrapOffset {
  readonly from: Point2D;
  readonly to: Point2D;
  /** Unit normal pointing away from the declared ink side. */
  readonly normal: Point2D;
  /** Effective displacement applied to both endpoints. */
  readonly displacement: Point2D;
  /** Positive for expansion, negative for choke, in coordinate units. */
  readonly signedDistance: number;
  /** The distance magnitude from the parameters, in coordinate units. */
  readonly distance: number;
}

export type TrapResult =
  | {
      readonly status: 'computed';
      readonly offset: TrapOffset;
      readonly issues: readonly Issue[];
    }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };
