import { describe, expect, it } from 'vitest';
import { computeTrapOffset, type TrapEdge, type TrapResult } from '../../../src/engines/color';

const TOLERANCE = 1e-12;

function expectClose(actual: number, expected: number): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(TOLERANCE);
}

function edge(
  overrides: Partial<TrapEdge> = {},
  parameters: Partial<TrapEdge['parameters']> = {},
): TrapEdge {
  return {
    from: { x: 0, y: 0 },
    to: { x: 10, y: 0 },
    parameters: { operation: 'expand', inkSide: 'left', distance: 1, ...parameters },
    ...overrides,
  };
}

function offsetOf(result: TrapResult) {
  if (result.status !== 'computed') throw new Error('expected a computed trap offset');
  return result.offset;
}

function codes(result: TrapResult): string[] {
  return result.issues.map((issue) => issue.code);
}

describe('normal orientation', () => {
  // Edge along +x. Left of that direction (counter-clockwise) is +y, so ink on
  // the left occupies y > 0 and the outward normal points to -y.
  it('points the normal away from the declared ink side', () => {
    const leftInk = offsetOf(computeTrapOffset(edge()));
    expect(leftInk.normal).toEqual({ x: 0, y: -1 });

    const rightInk = offsetOf(computeTrapOffset(edge({}, { inkSide: 'right' })));
    expectClose(rightInk.normal.x, 0);
    expectClose(rightInk.normal.y, 1);
  });

  it('expands away from the ink and chokes into it', () => {
    const expanded = offsetOf(computeTrapOffset(edge()));
    expectClose(expanded.from.y, -1);
    expectClose(expanded.to.y, -1);
    expect(expanded.signedDistance).toBe(1);

    const choked = offsetOf(computeTrapOffset(edge({}, { operation: 'choke' })));
    expectClose(choked.from.y, 1);
    expectClose(choked.to.y, 1);
    expect(choked.signedDistance).toBe(-1);
  });

  it('keeps the coordinates along the edge unchanged', () => {
    const result = offsetOf(computeTrapOffset(edge()));
    expectClose(result.from.x, 0);
    expectClose(result.to.x, 10);
  });
});

describe('signed distance semantics', () => {
  it('is positive for expansion and negative for choke', () => {
    expect(offsetOf(computeTrapOffset(edge({}, { distance: 2 }))).signedDistance).toBe(2);
    expect(
      offsetOf(computeTrapOffset(edge({}, { operation: 'choke', distance: 2 }))).signedDistance,
    ).toBe(-2);
  });

  it('reports the input magnitude independently of its sign', () => {
    const result = offsetOf(computeTrapOffset(edge({}, { operation: 'choke', distance: 2.5 })));
    expect(result.distance).toBe(2.5);
    expect(result.signedDistance).toBe(-2.5);
  });
});

describe('zero distance', () => {
  it('returns the original endpoints with an exact zero displacement', () => {
    const result = offsetOf(computeTrapOffset(edge({}, { distance: 0 })));
    expect(result.from).toEqual({ x: 0, y: 0 });
    expect(result.to).toEqual({ x: 10, y: 0 });
    expect(result.displacement).toEqual({ x: 0, y: 0 });
    expect(result.signedDistance).toBe(0);
    expect(result.distance).toBe(0);
  });

  it('still reports the normal for a zero distance', () => {
    expect(offsetOf(computeTrapOffset(edge({}, { distance: 0 }))).normal).toEqual({ x: 0, y: -1 });
  });
});

describe('geometric limits', () => {
  it('rejects an edge whose endpoints coincide', () => {
    const result = computeTrapOffset(edge({ to: { x: 0, y: 0 } }));
    expect(result.status).toBe('rejected');
    expect(codes(result)).toEqual(['trap.degenerate_edge']);
  });

  it('has no minimum length beyond exact zero', () => {
    const tiny = offsetOf(computeTrapOffset(edge({ to: { x: 1e-9, y: 0 } })));
    expectClose(tiny.normal.x, 0);
    expectClose(tiny.normal.y, -1);
  });

  it('normalises the normal for a diagonal edge', () => {
    const result = offsetOf(computeTrapOffset(edge({ to: { x: 3, y: 4 } })));
    expectClose(Math.hypot(result.normal.x, result.normal.y), 1);
    expectClose(result.normal.x, 0.8);
    expectClose(result.normal.y, -0.6);
  });

  it('does not unit-convert the distance', () => {
    const result = offsetOf(computeTrapOffset(edge({}, { distance: 12.5 })));
    expectClose(result.from.y, -12.5);
  });
});

describe('invalid parameters are rejected', () => {
  it('rejects a non-finite endpoint', () => {
    expect(codes(computeTrapOffset(edge({ from: { x: Number.NaN, y: 0 } })))).toEqual([
      'trap.invalid_input',
    ]);
  });

  it('rejects a negative distance', () => {
    expect(codes(computeTrapOffset(edge({}, { distance: -1 })))).toEqual(['trap.invalid_distance']);
  });

  it('rejects a non-finite distance', () => {
    expect(codes(computeTrapOffset(edge({}, { distance: Number.POSITIVE_INFINITY })))).toEqual([
      'trap.invalid_distance',
    ]);
  });

  it('rejects an unknown operation and an unknown side', () => {
    expect(codes(computeTrapOffset(edge({}, { operation: 'smear' as 'expand' })))).toEqual([
      'trap.invalid_operation',
    ]);
    expect(codes(computeTrapOffset(edge({}, { inkSide: 'middle' as 'left' })))).toEqual([
      'trap.invalid_side',
    ]);
  });

  it('rejects a non-object edge and a missing parameter block', () => {
    expect(codes(computeTrapOffset(null as unknown as TrapEdge))).toEqual(['trap.invalid_input']);
    const malformed = { from: { x: 0, y: 0 }, to: { x: 1, y: 0 } } as unknown as TrapEdge;
    expect(codes(computeTrapOffset(malformed))).toEqual(['trap.invalid_input']);
  });

  it('produces no offset when rejected', () => {
    expect('offset' in computeTrapOffset(edge({}, { distance: -1 }))).toBe(false);
  });
});

describe('purity', () => {
  it('does not mutate a frozen edge and is deterministic', () => {
    const frozen: TrapEdge = Object.freeze({
      from: Object.freeze({ x: 0, y: 0 }),
      to: Object.freeze({ x: 10, y: 0 }),
      parameters: Object.freeze({ operation: 'expand', inkSide: 'left', distance: 1 }),
    });
    const first = computeTrapOffset(frozen);
    const second = computeTrapOffset(frozen);
    expect(first).toEqual(second);
    expect(frozen.to).toEqual({ x: 10, y: 0 });
  });

  it('is symmetric for mirrored edges', () => {
    const up = offsetOf(computeTrapOffset(edge()));
    const down = offsetOf(computeTrapOffset(edge({}, { inkSide: 'right' })));
    expectClose(up.normal.y, -down.normal.y);
    expectClose(up.from.y, -down.from.y);
  });
});
