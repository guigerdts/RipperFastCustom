/**
 * Straight-edge trapping geometry.
 *
 * The operation is exact and deterministic: given a directed edge, the side
 * that owns the ink, an operation and a non-negative distance, it moves both
 * endpoints along the outward normal. Expansion moves the boundary away from
 * the ink; choke moves it into the ink. No join, polygon, raster or unit
 * conversion is involved; see `contracts/trapping.ts` for the full conventions.
 *
 * Exact zero is the only degenerate length rejected. No minimum meaningful
 * length is invented: a caller that supplies a very short edge keeps whatever
 * floating-point precision the arithmetic yields.
 */

import { TRAP_OPERATIONS, TRAP_SIDES } from './contracts/trapping';
import type {
  Point2D,
  TrapEdge,
  TrapOperation,
  TrapOffset,
  TrapResult,
  TrapSide,
} from './contracts/trapping';
import { createIssue, toJsonValue } from './contracts/issue';
import type { Issue } from './contracts/issue';
import { asRecord, isFiniteNumber } from './validation';

interface ParsedEdge {
  readonly from: Point2D;
  readonly to: Point2D;
  readonly operation: TrapOperation;
  readonly side: TrapSide;
  readonly distance: number;
}

type ParseResult =
  | { readonly ok: true; readonly edge: ParsedEdge }
  | { readonly ok: false; readonly issues: readonly Issue[] };

function isPoint(value: unknown): value is Point2D {
  const record = asRecord(value);
  return record !== undefined && isFiniteNumber(record.x) && isFiniteNumber(record.y);
}

function isTrapOperation(value: unknown): value is TrapOperation {
  return typeof value === 'string' && (TRAP_OPERATIONS as readonly string[]).includes(value);
}

function isTrapSide(value: unknown): value is TrapSide {
  return typeof value === 'string' && (TRAP_SIDES as readonly string[]).includes(value);
}

function invalidInput(parameter: string, value: unknown): Issue {
  return createIssue('trap.invalid_input', `Trap ${parameter} is missing or not finite.`, {
    offendingValue: toJsonValue(value),
    expected: 'a finite coordinate pair',
    parameter,
  });
}

function parseEdge(value: unknown): ParseResult {
  const record = asRecord(value);
  if (record === undefined) {
    return {
      ok: false,
      issues: [
        createIssue('trap.invalid_input', 'A trap edge must be an object.', {
          offendingValue: toJsonValue(value),
          expected: 'an edge with from, to and parameters',
        }),
      ],
    };
  }

  const { from, to } = record;
  const parameters = asRecord(record.parameters);
  const issues: Issue[] = [];

  if (!isPoint(from)) issues.push(invalidInput('from', from));
  if (!isPoint(to)) issues.push(invalidInput('to', to));

  let operation: TrapOperation | undefined;
  let side: TrapSide | undefined;
  let distance: number | undefined;

  if (parameters === undefined) {
    issues.push(invalidInput('parameters', record.parameters));
  } else {
    if (isTrapOperation(parameters.operation)) {
      operation = parameters.operation;
    } else {
      issues.push(
        createIssue('trap.invalid_operation', 'A trap operation must be "expand" or "choke".', {
          offendingValue: toJsonValue(parameters.operation),
          expected: TRAP_OPERATIONS.join(' | '),
          parameter: 'parameters.operation',
        }),
      );
    }

    if (isTrapSide(parameters.inkSide)) {
      side = parameters.inkSide;
    } else {
      issues.push(
        createIssue('trap.invalid_side', 'The ink side must be "left" or "right".', {
          offendingValue: toJsonValue(parameters.inkSide),
          expected: TRAP_SIDES.join(' | '),
          parameter: 'parameters.inkSide',
        }),
      );
    }

    if (isFiniteNumber(parameters.distance) && parameters.distance >= 0) {
      distance = parameters.distance;
    } else {
      issues.push(
        createIssue('trap.invalid_distance', 'The trap distance must be finite and non-negative.', {
          offendingValue: toJsonValue(parameters.distance),
          expected: 'a finite number >= 0, in the coordinate unit',
          parameter: 'parameters.distance',
        }),
      );
    }
  }

  if (issues.length > 0) return { ok: false, issues };

  if (
    !isPoint(from) ||
    !isPoint(to) ||
    operation === undefined ||
    side === undefined ||
    distance === undefined
  ) {
    return {
      ok: false,
      issues: [
        createIssue('trap.invalid_input', 'The trap edge could not be read.', {
          offendingValue: toJsonValue(value),
          expected: 'a finite edge and complete parameters',
        }),
      ],
    };
  }

  return { ok: true, edge: { from, to, operation, side, distance } };
}

/**
 * Offsets a straight edge by a signed trap distance. `normal` points away from
 * the declared ink side, so `expand` produces a positive `signedDistance` and
 * `choke` a negative one. A zero distance returns the original edge with an
 * exact zero displacement.
 */
export function computeTrapOffset(edge: TrapEdge): TrapResult {
  const parsed = parseEdge(edge);
  if (!parsed.ok) return { status: 'rejected', issues: parsed.issues };

  const { from, to, operation, side, distance } = parsed.edge;
  const dx = to.x - from.x;
  const dy = to.y - from.y;

  if (dx === 0 && dy === 0) {
    return {
      status: 'rejected',
      issues: [
        createIssue('trap.degenerate_edge', 'A trapping edge needs two distinct endpoints.', {
          offendingValue: toJsonValue({ from, to }),
          expected: 'from and to differ in at least one coordinate',
          parameter: 'from',
        }),
      ],
    };
  }

  const length = Math.hypot(dx, dy);
  const leftNormal: Point2D = { x: -dy / length, y: dx / length };
  const rightNormal: Point2D = { x: dy / length, y: -dx / length };
  const normal = side === 'left' ? rightNormal : leftNormal;

  const signedDistance = distance === 0 ? 0 : operation === 'expand' ? distance : -distance;
  const displacement: Point2D =
    signedDistance === 0
      ? { x: 0, y: 0 }
      : { x: normal.x * signedDistance, y: normal.y * signedDistance };

  const offset: TrapOffset = {
    from: { x: from.x + displacement.x, y: from.y + displacement.y },
    to: { x: to.x + displacement.x, y: to.y + displacement.y },
    normal,
    displacement,
    signedDistance,
    distance,
  };

  return { status: 'computed', offset, issues: [] };
}
