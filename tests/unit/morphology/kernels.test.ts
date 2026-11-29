import { describe, expect, it } from 'vitest';
import {
  createKernel,
  crossKernel,
  diskKernel,
  hasOriginOffset,
  MAX_KERNEL_RADIUS,
  parseKernel,
  squareKernel,
  type StructuringElement,
} from '../../../src/engines/morphology';

/** Sorted `dx,dy` pairs, for order-independent structural comparisons. */
function pairs(kernel: StructuringElement): string[] {
  return kernel.offsets.map(({ dx, dy }) => `${String(dx)},${String(dy)}`);
}

describe('kernel factories', () => {
  it('reduces every family to the origin at radius zero', () => {
    for (const factory of [squareKernel, crossKernel, diskKernel]) {
      expect(pairs(factory(0))).toEqual(['0,0']);
    }
  });

  it('builds a full 3x3 square at radius one', () => {
    const kernel = squareKernel(1);
    expect(kernel.offsets).toHaveLength(9);
    expect(pairs(kernel)).toEqual([
      '-1,-1',
      '0,-1',
      '1,-1',
      '-1,0',
      '0,0',
      '1,0',
      '-1,1',
      '0,1',
      '1,1',
    ]);
  });

  it('builds the 4-connected cross at radius one', () => {
    const kernel = crossKernel(1);
    expect(kernel.offsets).toHaveLength(5);
    expect(pairs(kernel)).toEqual(['0,-1', '-1,0', '0,0', '1,0', '0,1']);
  });

  it('makes the unit disk and the unit cross the same set', () => {
    expect(pairs(diskKernel(1))).toEqual(pairs(crossKernel(1)));
  });

  it('counts the expected offsets per family and radius', () => {
    expect(squareKernel(2).offsets).toHaveLength(25);
    expect(crossKernel(2).offsets).toHaveLength(13);
    expect(diskKernel(2).offsets).toHaveLength(13);
    expect(crossKernel(3).offsets).toHaveLength(25);
    expect(diskKernel(3).offsets).toHaveLength(29);
  });

  it('separates the disk from the cross at radius three', () => {
    const disk = new Set(pairs(diskKernel(3)));
    const cross = new Set(pairs(crossKernel(3)));
    expect(disk.size).toBe(29);
    expect(cross.size).toBe(25);
    expect([...cross].every((offset) => disk.has(offset))).toBe(true);
    expect(disk.has('2,2')).toBe(true);
    expect(cross.has('2,2')).toBe(false);
  });

  it('orders offsets by dy then dx regardless of insertion order', () => {
    const kernel = createKernel([
      { dx: 1, dy: 1 },
      { dx: -1, dy: 0 },
      { dx: 0, dy: -2 },
      { dx: 0, dy: 0 },
    ]);
    expect(pairs(kernel)).toEqual(['0,-2', '-1,0', '0,0', '1,1']);
  });

  it('freezes the kernel and its offset list', () => {
    const kernel = crossKernel(1);
    expect(Object.isFrozen(kernel)).toBe(true);
    expect(Object.isFrozen(kernel.offsets)).toBe(true);
    expect(Object.isFrozen(kernel.offsets[0])).toBe(true);
  });

  it('is deterministic across calls', () => {
    expect(pairs(squareKernel(3))).toEqual(pairs(squareKernel(3)));
    expect(pairs(diskKernel(4))).toEqual(pairs(diskKernel(4)));
  });

  it('accepts the documented maximum radius and rejects one more', () => {
    const diamond = 1 + 2 * MAX_KERNEL_RADIUS * (MAX_KERNEL_RADIUS + 1);
    expect(crossKernel(MAX_KERNEL_RADIUS).offsets).toHaveLength(diamond);
    expect(() => crossKernel(MAX_KERNEL_RADIUS + 1)).toThrow(RangeError);
  });

  it('throws for negative, fractional and non-finite radii', () => {
    for (const radius of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => squareKernel(radius)).toThrow(RangeError);
      expect(() => crossKernel(radius)).toThrow(RangeError);
      expect(() => diskKernel(radius)).toThrow(RangeError);
    }
  });
});

describe('createKernel', () => {
  it('rejects an empty offset list', () => {
    expect(() => createKernel([])).toThrow(/at least one offset/);
  });

  it('rejects duplicate offsets instead of merging them', () => {
    expect(() =>
      createKernel([
        { dx: 0, dy: 0 },
        { dx: 0, dy: 0 },
      ]),
    ).toThrow(/more than once/);
  });

  it('rejects non-integer and non-finite offsets', () => {
    for (const offset of [
      { dx: 0.5, dy: 0 },
      { dx: 0, dy: Number.NaN },
      { dx: Number.POSITIVE_INFINITY, dy: 0 },
    ]) {
      expect(() => createKernel([offset])).toThrow(RangeError);
    }
  });

  it('accepts an asymmetric element', () => {
    const kernel = createKernel([
      { dx: 0, dy: 0 },
      { dx: 1, dy: 0 },
    ]);
    expect(pairs(kernel)).toEqual(['0,0', '1,0']);
    expect(hasOriginOffset(kernel)).toBe(true);
  });
});

describe('parseKernel', () => {
  it('reports a non-object value', () => {
    const parsed = parseKernel(null);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.issues[0]?.code).toBe('kernel.invalid_offsets');
  });

  it('reports a missing offsets array', () => {
    const parsed = parseKernel({});
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.issues[0]?.code).toBe('kernel.invalid_offsets');
  });

  it('uses the dedicated empty code for an empty set', () => {
    const parsed = parseKernel({ offsets: [] });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.issues[0]?.code).toBe('kernel.empty');
  });

  it('reports every malformed offset, not only the first', () => {
    const parsed = parseKernel({
      offsets: [
        { dx: 0, dy: 0 },
        { dx: 'x', dy: 0 },
        { dx: 0.5, dy: 1 },
      ],
    });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.issues).toHaveLength(2);
      expect(parsed.issues.map((issue) => issue.code)).toEqual([
        'kernel.invalid_offsets',
        'kernel.invalid_offsets',
      ]);
    }
  });

  it('returns the canonical form of a valid kernel', () => {
    const parsed = parseKernel({
      offsets: [
        { dx: 1, dy: 0 },
        { dx: 0, dy: 0 },
      ],
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(pairs(parsed.kernel)).toEqual(['0,0', '1,0']);
  });
});

describe('hasOriginOffset', () => {
  it('is true when the element contains the origin', () => {
    expect(hasOriginOffset(crossKernel(2))).toBe(true);
    expect(hasOriginOffset(diskKernel(3))).toBe(true);
  });

  it('is false when the element omits the origin', () => {
    expect(hasOriginOffset(createKernel([{ dx: 1, dy: 0 }]))).toBe(false);
    expect(hasOriginOffset(createKernel([{ dx: -1, dy: 1 }]))).toBe(false);
  });
});
