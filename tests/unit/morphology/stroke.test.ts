import { describe, expect, it } from 'vitest';
import {
  crossKernel,
  expandStroke,
  MAX_KERNEL_RADIUS,
  type CoveragePlane,
  type MorphologyOptions,
} from '../../../src/engines/morphology';
import {
  computed,
  computedMask,
  countCovered,
  countValue,
  numbers,
  plane,
  render,
  snapshot,
  withCells,
} from './fixtures';

describe('stroke expansion', () => {
  it('is the identity at radius zero', () => {
    const source = plane(
      5,
      4,
      [0, 64, 128, 192, 255, 255, 192, 128, 64, 0, 0, 0, 255, 255, 0, 0, 32, 64, 96, 128],
    );
    const result = expandStroke(source, 0);
    expect(result.status).toBe('computed');
    expect(computed(result).operation).toBe('expand-stroke');
    expect(numbers(computedMask(result))).toEqual(numbers(source));
    expect(computedMask(result).data).not.toBe(source.data);
  });

  it('adds the four-connected neighbours at radius one', () => {
    const result = expandStroke(withCells(3, 3, [[1, 1]]), 1);
    expect(render(computedMask(result))).toEqual(['.#.', '###', '.#.']);
    expect(countValue(computedMask(result))).toBe(5);
  });

  it('approximates a disk at radius two', () => {
    const result = expandStroke(withCells(5, 5, [[2, 2]]), 2);
    expect(render(computedMask(result))).toEqual(['..#..', '.###.', '#####', '.###.', '..#..']);
    expect(countValue(computedMask(result))).toBe(13);
  });

  it('uses the discrete disk rather than the cross at radius three', () => {
    const result = expandStroke(withCells(7, 7, [[3, 3]]), 3);
    expect(render(computedMask(result))).toEqual([
      '...#...',
      '.#####.',
      '.#####.',
      '#######',
      '.#####.',
      '.#####.',
      '...#...',
    ]);
    expect(countValue(computedMask(result))).toBe(29);
    expect(countValue(computedMask(result))).not.toBe(crossKernel(3).offsets.length);
  });

  it('clips at the canvas instead of growing past it', () => {
    const result = expandStroke(withCells(3, 3, [[0, 0]]), 1);
    expect(render(computedMask(result))).toEqual(['##.', '#..', '...']);
    expect(computedMask(result)).toMatchObject({ width: 3, height: 3 });
  });

  it('is extensive: every original cell survives', () => {
    const source = withCells(7, 5, [
      [1, 1],
      [3, 2],
      [5, 3],
    ]);
    for (const radius of [0, 1, 2, 3]) {
      const expanded = numbers(computedMask(expandStroke(source, radius)));
      numbers(source).forEach((sample, index) => {
        expect(expanded[index]).toBeGreaterThanOrEqual(sample);
      });
    }
  });

  it('is monotone in the radius', () => {
    const source = withCells(9, 9, [[4, 4]]);
    const one = numbers(computedMask(expandStroke(source, 1)));
    const two = numbers(computedMask(expandStroke(source, 2)));
    const three = numbers(computedMask(expandStroke(source, 3)));
    for (let index = 0; index < one.length; index += 1) {
      expect(two[index]).toBeGreaterThanOrEqual(one[index] ?? 0);
      expect(three[index]).toBeGreaterThanOrEqual(two[index] ?? 0);
    }
  });

  it('is deterministic and does not mutate its input', () => {
    const source = withCells(6, 6, [
      [2, 2],
      [3, 3],
    ]);
    const before = snapshot(source);
    const first = expandStroke(source, 2);
    const second = expandStroke(source, 2);
    expect(first).toEqual(second);
    expect(source.data).toEqual(before);
    expect(countCovered(computedMask(first))).toBeGreaterThan(2);
  });
});

describe('stroke expansion rejection', () => {
  const valid = withCells(3, 3, [[1, 1]]);

  it('rejects negative, fractional, non-finite and oversized radii', () => {
    for (const radius of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, MAX_KERNEL_RADIUS + 1]) {
      const result = expandStroke(valid, radius);
      expect(result.status).toBe('rejected');
      if (result.status === 'rejected') {
        expect(result.issues.map((issue) => issue.code)).toEqual(['stroke.invalid_radius']);
        expect('mask' in result).toBe(false);
      }
    }
  });

  it('rejects an invalid plane', () => {
    const result = expandStroke({ width: 3, height: 3, data: new Uint8Array(2) }, 1);
    expect(result.status).toBe('rejected');
    if (result.status === 'rejected') {
      expect(result.issues.map((issue) => issue.code)).toEqual(['mask.invalid_data_length']);
    }
  });

  it('rejects an unknown boundary policy', () => {
    const result = expandStroke(valid, 1, {
      outside: 'mirror',
    } as unknown as MorphologyOptions);
    expect(result.status).toBe('rejected');
    if (result.status === 'rejected') {
      expect(result.issues.map((issue) => issue.code)).toEqual(['operation.invalid_boundary']);
    }
  });

  it('reports the plane, the boundary and the radius together', () => {
    const result = expandStroke(null as unknown as CoveragePlane, -2, {
      outside: 'nope',
    } as unknown as MorphologyOptions);
    expect(result.status).toBe('rejected');
    if (result.status === 'rejected') {
      const codes = result.issues.map((issue) => issue.code);
      expect(codes).toContain('mask.invalid_data');
      expect(codes).toContain('operation.invalid_boundary');
      expect(codes).toContain('stroke.invalid_radius');
    }
  });
});
