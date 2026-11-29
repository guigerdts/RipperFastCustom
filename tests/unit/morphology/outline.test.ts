import { describe, expect, it } from 'vitest';
import {
  computeOutline,
  createKernel,
  crossKernel,
  type CoveragePlane,
} from '../../../src/engines/morphology';
import {
  computed,
  computedMask,
  countCovered,
  countValue,
  crop,
  filled,
  numbers,
  plane,
  rectangle,
  render,
  snapshot,
  withCells,
} from './fixtures';

const cross1 = crossKernel(1);

describe('outline', () => {
  it('returns the boundary band of a block as a morphological gradient', () => {
    const block = rectangle(7, 7, 1, 1, 5, 5);
    const result = computeOutline(block, cross1);
    expect(result.status).toBe('computed');
    expect(computed(result).operation).toBe('outline');
    expect(result.issues).toEqual([]);
    expect(render(computedMask(result))).toEqual([
      '.#####.',
      '#######',
      '##...##',
      '##...##',
      '##...##',
      '#######',
      '.#####.',
    ]);
    expect(countValue(computedMask(result))).toBe(36);
  });

  it('leaves an empty plane empty', () => {
    const result = computeOutline(filled(5, 4, 0), cross1);
    expect(countCovered(computedMask(result))).toBe(0);
  });

  it('outlines the border of a full plane when outside is empty', () => {
    const result = computeOutline(filled(3, 3), cross1, { outside: 'empty' });
    expect(render(computedMask(result))).toEqual(['###', '#.#', '###']);
    expect(countValue(computedMask(result))).toBe(8);
  });

  it('returns nothing for a full plane when outside is covered', () => {
    const result = computeOutline(filled(3, 3), cross1, { outside: 'full' });
    expect(countCovered(computedMask(result))).toBe(0);
  });

  it('reports the local coverage range on a grayscale plane', () => {
    const row = plane(5, 1, [0, 64, 128, 192, 255]);
    const kernel = createKernel([
      { dx: -1, dy: 0 },
      { dx: 0, dy: 0 },
    ]);
    expect(numbers(computedMask(computeOutline(row, kernel)))).toEqual([64, 128, 128, 127, 63]);
  });

  it('is never negative when the kernel contains the origin', () => {
    const block = rectangle(9, 9, 3, 3, 5, 5);
    const outline = computedMask(computeOutline(block, cross1));
    for (const sample of outline.data) expect(sample).toBeGreaterThanOrEqual(0);
    expect(outline.data).toBeInstanceOf(Uint8Array);
  });

  it('agrees with the dilation when the erosion is empty', () => {
    const bar = withCells(5, 5, [
      [2, 1],
      [2, 2],
      [2, 3],
    ]);
    const element = createKernel([
      { dx: 0, dy: 0 },
      { dx: 1, dy: 0 },
    ]);
    const outline = computedMask(computeOutline(bar, element));
    expect(countValue(outline)).toBe(6);
    expect(render(outline)).toEqual(['.....', '..##.', '..##.', '..##.', '.....']);
  });

  it('rejects a kernel that omits the origin', () => {
    const result = computeOutline(filled(3, 3), createKernel([{ dx: 1, dy: 0 }]));
    expect(result.status).toBe('rejected');
    if (result.status === 'rejected') {
      expect(result.issues.map((issue) => issue.code)).toEqual(['operation.kernel_without_origin']);
      expect('mask' in result).toBe(false);
    }
  });

  it('leaves the interior identical under either boundary policy', () => {
    const block = rectangle(9, 9, 3, 3, 5, 5);
    const empty = computedMask(computeOutline(block, cross1, { outside: 'empty' }));
    const full = computedMask(computeOutline(block, cross1, { outside: 'full' }));
    expect(crop(empty, 1, 1, 7, 7)).toEqual(crop(full, 1, 1, 7, 7));
  });

  it('rejects an invalid plane', () => {
    const result = computeOutline(
      { width: 0, height: 1, data: new Uint8Array(0) } as CoveragePlane,
      cross1,
    );
    expect(result.status).toBe('rejected');
    if (result.status === 'rejected') {
      expect(result.issues.map((issue) => issue.code)).toContain('mask.invalid_dimensions');
    }
  });

  it('is deterministic and does not mutate its input', () => {
    const block = rectangle(7, 7, 1, 1, 5, 5);
    const before = snapshot(block);
    const first = computeOutline(block, cross1);
    const second = computeOutline(block, cross1);
    expect(first).toEqual(second);
    expect(block.data).toEqual(before);
    expect(computedMask(first).data).not.toBe(block.data);
  });
});
