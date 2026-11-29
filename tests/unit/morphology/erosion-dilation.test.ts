import { describe, expect, it } from 'vitest';
import {
  createKernel,
  crossKernel,
  dilateMask,
  erodeMask,
  squareKernel,
  type CoveragePlane,
  type MorphologyOptions,
  type StructuringElement,
} from '../../../src/engines/morphology';
import {
  complement,
  computed,
  computedMask,
  countCovered,
  countValue,
  crop,
  filled,
  numbers,
  plane,
  rectangle,
  reflect,
  render,
  snapshot,
  withCells,
} from './fixtures';

const cross1 = crossKernel(1);
const square1 = squareKernel(1);

/** A deterministic intermediate-coverage plane, used by the property checks. */
function gradientPlane(width: number, height: number): CoveragePlane {
  const samples: number[] = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) samples.push((x * 37 + y * 91) % 256);
  }
  return plane(width, height, samples);
}

describe('erosion', () => {
  it('shrinks a 5x3 block to the cells whose whole cross is covered', () => {
    const block = rectangle(7, 5, 1, 1, 5, 3);
    const result = erodeMask(block, cross1);
    expect(result.status).toBe('computed');
    expect(computed(result).operation).toBe('erode');
    expect(result.issues).toEqual([]);
    expect(render(computedMask(result))).toEqual([
      '.......',
      '.......',
      '..###..',
      '.......',
      '.......',
    ]);
    expect(countValue(computedMask(result))).toBe(3);
  });

  it('erases a lone cell when any neighbour is empty', () => {
    const result = erodeMask(withCells(3, 3, [[1, 1]]), cross1);
    expect(countCovered(computedMask(result))).toBe(0);
  });

  it('keeps only the centre of a full plane when outside is empty', () => {
    const full = filled(3, 3);
    expect(render(computedMask(erodeMask(full, cross1)))).toEqual(['...', '.#.', '...']);
    expect(computedMask(erodeMask(full, cross1, { outside: 'full' }))).toEqual(full);
  });

  it('preserves intermediate coverage instead of binarising it', () => {
    const row = plane(5, 1, [0, 64, 128, 192, 255]);
    const kernel = createKernel([
      { dx: -1, dy: 0 },
      { dx: 0, dy: 0 },
    ]);
    expect(numbers(computedMask(erodeMask(row, kernel)))).toEqual([0, 0, 64, 128, 192]);
  });
});

describe('dilation', () => {
  it('grows a 5x3 block by one cell in every direction', () => {
    const block = rectangle(7, 5, 1, 1, 5, 3);
    const result = dilateMask(block, cross1);
    expect(result.status).toBe('computed');
    expect(computed(result).operation).toBe('dilate');
    expect(render(computedMask(result))).toEqual([
      '.#####.',
      '#######',
      '#######',
      '#######',
      '.#####.',
    ]);
    expect(countValue(computedMask(result))).toBe(31);
  });

  it('turns a lone cell into a plus with the cross kernel', () => {
    const result = dilateMask(withCells(3, 3, [[1, 1]]), cross1);
    expect(render(computedMask(result))).toEqual(['.#.', '###', '.#.']);
  });

  it('turns a lone cell into a full square with the square kernel', () => {
    const result = dilateMask(withCells(3, 3, [[1, 1]]), square1);
    expect(render(computedMask(result))).toEqual(['###', '###', '###']);
  });

  it('is not clipped to the canvas and never invents cells beyond it', () => {
    const result = dilateMask(withCells(3, 3, [[0, 0]]), cross1);
    expect(render(computedMask(result))).toEqual(['##.', '#..', '...']);
    expect(computedMask(result)).toMatchObject({ width: 3, height: 3 });
  });

  it('preserves intermediate coverage as a local maximum', () => {
    const row = plane(5, 1, [0, 64, 128, 192, 255]);
    const kernel = createKernel([
      { dx: -1, dy: 0 },
      { dx: 0, dy: 0 },
    ]);
    expect(numbers(computedMask(dilateMask(row, kernel)))).toEqual([64, 128, 192, 255, 255]);
  });
});

describe('asymmetric structuring elements', () => {
  const rightward = createKernel([
    { dx: 0, dy: 0 },
    { dx: 1, dy: 0 },
  ]);
  const row = plane(5, 1, [0, 255, 255, 0, 0]);

  it('erodes towards the scanned offset', () => {
    expect(numbers(computedMask(erodeMask(row, rightward)))).toEqual([0, 255, 0, 0, 0]);
  });

  it('dilates by the set-theoretic sum, extending in the offset direction', () => {
    expect(numbers(computedMask(dilateMask(row, rightward)))).toEqual([0, 255, 255, 255, 0]);
  });

  it('mirrors the growth when the element is reflected', () => {
    const leftward = reflect(rightward);
    expect(numbers(computedMask(dilateMask(row, leftward)))).toEqual([255, 255, 255, 0, 0]);
  });
});

describe('canvas boundaries', () => {
  it('treats outside samples as empty by default and full on request', () => {
    const single = plane(1, 1, [128]);
    expect(numbers(computedMask(erodeMask(single, cross1)))).toEqual([0]);
    expect(numbers(computedMask(dilateMask(single, cross1)))).toEqual([128]);
    expect(numbers(computedMask(erodeMask(single, cross1, { outside: 'full' })))).toEqual([128]);
    expect(numbers(computedMask(dilateMask(single, cross1, { outside: 'full' })))).toEqual([255]);
  });

  it('leaves the interior identical under either policy', () => {
    const block = rectangle(9, 9, 3, 3, 5, 5);
    for (const operation of [erodeMask, dilateMask]) {
      const empty = computedMask(operation(block, cross1, { outside: 'empty' }));
      const full = computedMask(operation(block, cross1, { outside: 'full' }));
      expect(crop(empty, 1, 1, 7, 7)).toEqual(crop(full, 1, 1, 7, 7));
    }
  });
});

describe('empty input', () => {
  it('maps an all-zero plane to an all-zero plane', () => {
    const empty = filled(4, 3, 0);
    for (const operation of [erodeMask, dilateMask]) {
      expect(countCovered(computedMask(operation(empty, cross1)))).toBe(0);
    }
  });
});

describe('mathematical properties', () => {
  it('holds the erosion/dilation duality for a symmetric kernel', () => {
    const block = rectangle(7, 5, 1, 1, 5, 3);
    const eroded = computedMask(erodeMask(block, cross1, { outside: 'empty' }));
    const dual = complement(
      computedMask(dilateMask(complement(block), cross1, { outside: 'full' })),
    );
    expect(eroded).toEqual(dual);
  });

  it('holds the duality with a reflected kernel for an asymmetric element', () => {
    const element = createKernel([
      { dx: 0, dy: 0 },
      { dx: 1, dy: 0 },
      { dx: 0, dy: 1 },
    ]);
    const source = gradientPlane(6, 5);
    const eroded = computedMask(erodeMask(source, element, { outside: 'empty' }));
    const dual = complement(
      computedMask(dilateMask(complement(source), reflect(element), { outside: 'full' })),
    );
    expect(eroded).toEqual(dual);
  });

  it('is extensive for dilation and anti-extensive for erosion when the origin is present', () => {
    const source = gradientPlane(6, 5);
    const base = numbers(source);
    for (const kernel of [
      cross1,
      square1,
      createKernel([
        { dx: 0, dy: 0 },
        { dx: 2, dy: 1 },
      ]),
    ]) {
      const dilated = numbers(computedMask(dilateMask(source, kernel)));
      const eroded = numbers(computedMask(erodeMask(source, kernel)));
      for (let index = 0; index < base.length; index += 1) {
        expect(dilated[index]).toBeGreaterThanOrEqual(base[index] ?? 0);
        expect(eroded[index]).toBeLessThanOrEqual(base[index] ?? 0);
      }
    }
  });

  it('is monotone: a smaller plane stays smaller after either operation', () => {
    const small = withCells(5, 5, [[2, 2]]);
    const large = rectangle(5, 5, 1, 1, 3, 3);
    for (const operation of [erodeMask, dilateMask]) {
      const a = numbers(computedMask(operation(small, cross1)));
      const b = numbers(computedMask(operation(large, cross1)));
      for (let index = 0; index < a.length; index += 1) {
        expect(a[index]).toBeLessThanOrEqual(b[index] ?? 0);
      }
    }
  });

  it('composes two cross dilations into one dilation by the summed kernel', () => {
    const source = gradientPlane(7, 6);
    const twice = computedMask(dilateMask(computedMask(dilateMask(source, cross1)), cross1));
    const once = computedMask(dilateMask(source, crossKernel(2)));
    expect(twice).toEqual(once);
  });

  it('composes two cross erosions into one erosion by the summed kernel', () => {
    const source = gradientPlane(7, 6);
    const twice = computedMask(erodeMask(computedMask(erodeMask(source, cross1)), cross1));
    const once = computedMask(erodeMask(source, crossKernel(2)));
    expect(twice).toEqual(once);
  });
});

describe('determinism and immutability', () => {
  it('returns the same samples for the same input', () => {
    const source = gradientPlane(6, 4);
    for (const operation of [erodeMask, dilateMask]) {
      expect(operation(source, cross1)).toEqual(operation(source, cross1));
    }
  });

  it('never mutates the input plane or reuses its buffer', () => {
    const source = gradientPlane(6, 4);
    const before = snapshot(source);
    for (const operation of [erodeMask, dilateMask]) {
      const result = computedMask(operation(source, cross1));
      expect(result.data).not.toBe(source.data);
      expect(source.data).toEqual(before);
    }
  });
});

describe('rejected input', () => {
  it('rejects a non-object plane', () => {
    const result = erodeMask(null as unknown as CoveragePlane, cross1);
    expect(result.status).toBe('rejected');
    if (result.status === 'rejected') {
      expect(result.issues.map((issue) => issue.code)).toEqual(['mask.invalid_data']);
      expect('mask' in result).toBe(false);
    }
  });

  it('rejects non-positive and fractional dimensions', () => {
    for (const width of [0, -1, 2.5, Number.NaN]) {
      const result = dilateMask(
        { width, height: 2, data: new Uint8Array(4) } as CoveragePlane,
        cross1,
      );
      expect(result.status).toBe('rejected');
      if (result.status === 'rejected') {
        expect(result.issues.map((issue) => issue.code)).toContain('mask.invalid_dimensions');
      }
    }
  });

  it('rejects a data buffer of the wrong length', () => {
    const result = erodeMask({ width: 3, height: 3, data: new Uint8Array(8) }, cross1);
    expect(result.status).toBe('rejected');
    if (result.status === 'rejected') {
      expect(result.issues.map((issue) => issue.code)).toEqual(['mask.invalid_data_length']);
    }
  });

  it('rejects a data field that is not a Uint8Array', () => {
    const result = erodeMask(
      { width: 2, height: 2, data: [0, 0, 0, 0] } as unknown as CoveragePlane,
      cross1,
    );
    expect(result.status).toBe('rejected');
    if (result.status === 'rejected') {
      expect(result.issues.map((issue) => issue.code)).toEqual(['mask.invalid_data']);
    }
  });

  it('rejects an empty or malformed kernel', () => {
    for (const kernel of [
      { offsets: [] },
      { offsets: [{ dx: 0.5, dy: 0 }] },
      { offsets: 'cross' },
    ] as unknown as StructuringElement[]) {
      const result = erodeMask(filled(2, 2), kernel);
      expect(result.status).toBe('rejected');
      if (result.status === 'rejected') {
        expect(result.issues[0]?.code).toMatch(/^kernel\./);
      }
    }
  });

  it('rejects an unknown boundary policy', () => {
    const result = dilateMask(filled(2, 2), cross1, {
      outside: 'diagonal',
    } as unknown as MorphologyOptions);
    expect(result.status).toBe('rejected');
    if (result.status === 'rejected') {
      expect(result.issues.map((issue) => issue.code)).toEqual(['operation.invalid_boundary']);
    }
  });

  it('reports every failing input together', () => {
    const result = erodeMask({ width: 0, height: 0, data: new Uint8Array(0) }, { offsets: [] }, {
      outside: 'nope',
    } as unknown as MorphologyOptions);
    expect(result.status).toBe('rejected');
    if (result.status === 'rejected') {
      const codes = result.issues.map((issue) => issue.code);
      expect(codes).toContain('mask.invalid_dimensions');
      expect(codes).toContain('kernel.empty');
      expect(codes).toContain('operation.invalid_boundary');
    }
  });
});
