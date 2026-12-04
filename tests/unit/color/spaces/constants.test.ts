import { describe, expect, it } from 'vitest';
import {
  CIELAB_EPSILON,
  CIELAB_KAPPA,
  D65_X,
  D65_Y,
  D65_Z,
  RGB_TO_XYZ_D65,
  SRGB_DECODE_THRESHOLD,
  SRGB_DENOMINATOR,
  SRGB_EPSILON,
  SRGB_GAMMA,
  SRGB_OFFSET,
  SRGB_SLOPE,
  XYZ_TO_RGB_D65,
} from '../../../../src/engines/color/spaces/constants';

function at(matrix: readonly (readonly number[])[], row: number, column: number): number {
  const value = matrix[row]?.[column];
  if (value === undefined) throw new Error('matrix entry missing');
  return value;
}

function multiply(
  left: readonly (readonly number[])[],
  right: readonly (readonly number[])[],
): number[][] {
  return left.map(
    (row, i) =>
      right[0]?.map((_entry, j) =>
        row.reduce((sum, _value, k) => sum + at(left, i, k) * at(right, k, j), 0),
      ) ?? [],
  );
}

const linearBranch = (t: number): number => (CIELAB_KAPPA * t + 16) / 116;
const cubeBranch = (t: number): number => Math.cbrt(t);

describe('color space constants', () => {
  it('declares the IEC 61966-2-1 sRGB transfer constants', () => {
    expect(SRGB_EPSILON).toBe(0.0031308);
    expect(SRGB_DECODE_THRESHOLD).toBe(0.04045);
    expect(SRGB_SLOPE).toBe(12.92);
    expect(SRGB_OFFSET).toBe(0.055);
    expect(SRGB_DENOMINATOR).toBe(1.055);
    expect(SRGB_GAMMA).toBe(2.4);
  });

  it('maps D65 white through the RGB to XYZ matrix', () => {
    const white = [D65_X, D65_Y, D65_Z];
    expect(white).toEqual([0.95047, 1, 1.08883]);

    [0, 1, 2].forEach((row) => {
      const columnSum = [0, 1, 2].reduce((sum, col) => sum + at(RGB_TO_XYZ_D65, row, col), 0);
      expect(columnSum).toBeCloseTo(white[row] ?? 0, 6);
    });
  });

  it('maps D65 white back to unit RGB', () => {
    const white = [D65_X, D65_Y, D65_Z];
    const rgb = [0, 1, 2].map((row) =>
      [0, 1, 2].reduce((sum, col) => sum + at(XYZ_TO_RGB_D65, row, col) * (white[col] ?? 0), 0),
    );

    rgb.forEach((channel) => expect(channel).toBeCloseTo(1, 5));
  });

  it('declares matrices that invert each other', () => {
    const product = multiply(XYZ_TO_RGB_D65, RGB_TO_XYZ_D65);
    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 3; column += 1) {
        const expected = row === column ? 1 : 0;
        expect(product[row]?.[column]).toBeCloseTo(expected, 5);
      }
    }
  });

  it('declares the CIELAB piecewise constants', () => {
    expect(CIELAB_EPSILON).toBeCloseTo(216 / 24389, 14);
    expect(CIELAB_KAPPA).toBeCloseTo(24389 / 27, 14);
  });

  it('uses the linear branch for zero and negative t, as required by CIELAB', () => {
    expect(linearBranch(0)).toBeCloseTo(4 / 29, 14);
    expect(linearBranch(-CIELAB_EPSILON)).toBeLessThan(linearBranch(0));
    expect(Number.isFinite(linearBranch(-1))).toBe(true);
  });

  it('is continuous immediately on both sides of epsilon', () => {
    expect(linearBranch(CIELAB_EPSILON)).toBeCloseTo(cubeBranch(CIELAB_EPSILON), 14);

    const below = CIELAB_EPSILON - 1e-9;
    const above = CIELAB_EPSILON + 1e-9;
    expect(Math.abs(linearBranch(below) - cubeBranch(above))).toBeLessThan(1e-6);
  });
});
