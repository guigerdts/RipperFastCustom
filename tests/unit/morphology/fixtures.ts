import type {
  CoveragePlane,
  MorphologyResult,
  StructuringElement,
} from '../../../src/engines/morphology';
import { createKernel } from '../../../src/engines/morphology';

/** Builds a plane from an explicit row-major sample list. */
export function plane(width: number, height: number, data: readonly number[]): CoveragePlane {
  if (data.length !== width * height) {
    throw new RangeError(
      `expected ${String(width * height)} samples, received ${String(data.length)}`,
    );
  }
  return { width, height, data: Uint8Array.from(data) };
}

/** Builds a plane with every cell set to the same coverage. */
export function filled(width: number, height: number, value = 255): CoveragePlane {
  return { width, height, data: new Uint8Array(width * height).fill(value) };
}

/** Builds a plane with the given cells set and every other cell empty. */
export function withCells(
  width: number,
  height: number,
  cells: readonly (readonly [number, number])[],
  value = 255,
): CoveragePlane {
  const data = new Uint8Array(width * height);
  for (const [x, y] of cells) {
    if (x < 0 || y < 0 || x >= width || y >= height) {
      throw new RangeError(
        `cell (${String(x)}, ${String(y)}) is outside a ${String(width)}x${String(height)} plane`,
      );
    }
    data[y * width + x] = value;
  }
  return { width, height, data };
}

/** Builds a plane with an inclusive rectangular block set. */
export function rectangle(
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  value = 255,
): CoveragePlane {
  const cells: (readonly [number, number])[] = [];
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) cells.push([x, y]);
  }
  return withCells(width, height, cells, value);
}

/** Renders a plane as rows: `#` full, `.` empty, `+` intermediate coverage. */
export function render(mask: CoveragePlane): string[] {
  const rows: string[] = [];
  for (let y = 0; y < mask.height; y += 1) {
    let row = '';
    for (let x = 0; x < mask.width; x += 1) {
      const value = mask.data[y * mask.width + x] ?? 0;
      row += value === 255 ? '#' : value === 0 ? '.' : '+';
    }
    rows.push(row);
  }
  return rows;
}

/** Row-major samples as a plain array, for exact comparisons. */
export function numbers(mask: CoveragePlane): number[] {
  return Array.from(mask.data);
}

/** Sample-by-sample complement in the unsigned coverage range. */
export function complement(mask: CoveragePlane): CoveragePlane {
  const data = new Uint8Array(mask.data.length);
  for (let index = 0; index < data.length; index += 1) {
    data[index] = 255 - (mask.data[index] ?? 0);
  }
  return { width: mask.width, height: mask.height, data };
}

/** Reflected structuring element: every offset `(dx, dy)` becomes `(-dx, -dy)`. */
export function reflect(kernel: StructuringElement): StructuringElement {
  return createKernel(kernel.offsets.map(({ dx, dy }) => ({ dx: -dx, dy: -dy })));
}

/** Counts cells equal to `value`. */
export function countValue(mask: CoveragePlane, value = 255): number {
  let count = 0;
  for (const sample of mask.data) if (sample === value) count += 1;
  return count;
}

/** Counts cells that are not empty. */
export function countCovered(mask: CoveragePlane): number {
  let count = 0;
  for (const sample of mask.data) if (sample !== 0) count += 1;
  return count;
}

/** Defensive copy of the sample buffer, for no-mutation checks. */
export function snapshot(mask: CoveragePlane): Uint8Array {
  return Uint8Array.from(mask.data);
}

/** Extracts an inclusive sub-rectangle, for boundary-invariance checks. */
export function crop(
  mask: CoveragePlane,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): CoveragePlane {
  const cells: number[] = [];
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) cells.push(mask.data[y * mask.width + x] ?? 0);
  }
  return plane(x1 - x0 + 1, y1 - y0 + 1, cells);
}

/** Asserts a computed result and returns the computed envelope. */
export function computed(
  result: MorphologyResult,
): Extract<MorphologyResult, { readonly status: 'computed' }> {
  if (result.status !== 'computed') {
    throw new Error(
      `expected a computed result, received rejected: ${JSON.stringify(result.issues)}`,
    );
  }
  return result;
}

/** Asserts a computed result and returns its plane. */
export function computedMask(result: MorphologyResult): CoveragePlane {
  return computed(result).mask;
}
