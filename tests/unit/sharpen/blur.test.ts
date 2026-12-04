import { describe, expect, it } from 'vitest';
import { blurPlane, gaussianKernel } from '../../../src/engines/sharpen/blur';

describe('separable Gaussian blur', () => {
  it('builds a symmetric, normalised kernel in pixel units', () => {
    const kernel = gaussianKernel(1);
    expect(Array.from(kernel)).toHaveLength(3);
    expect(kernel.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 12);
    expect(kernel[0]).toBeCloseTo(kernel[2] ?? 0, 12);
    expect(kernel[1]).toBeGreaterThan(kernel[0] ?? 0);
  });

  it('derives sigma from radiusPx and rejects invalid radii', () => {
    expect(gaussianKernel(4).length).toBe(9);
    expect(() => gaussianKernel(0)).toThrow(/radius/i);
    expect(() => gaussianKernel(Number.NaN)).toThrow(/radius/i);
  });

  it('leaves a uniform plane unchanged', () => {
    const plane = new Float64Array(16).fill(0.4);
    const blurred = blurPlane(plane, 4, 4, 2);
    expect(Array.from(blurred)).toEqual(Array.from(plane));
  });

  it('spreads an impulse symmetrically with clamp-to-edge boundaries', () => {
    const plane = new Float64Array(9);
    plane[4] = 1;
    const blurred = blurPlane(plane, 3, 3, 1);
    const kernel = gaussianKernel(1);
    const a = kernel[0] ?? 0;
    const b = kernel[1] ?? 0;
    expect(blurred[4]).toBeCloseTo(b * b, 10);
    expect(blurred[1]).toBeCloseTo(a * b, 10);
    expect(blurred[0]).toBeCloseTo(a * a, 10);
    expect(Array.from(blurred).reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 10);
  });

  it('does not mutate the source plane', () => {
    const plane = new Float64Array(4);
    plane[0] = 1;
    const before = Array.from(plane);
    blurPlane(plane, 2, 2, 1);
    expect(Array.from(plane)).toEqual(before);
  });
});
