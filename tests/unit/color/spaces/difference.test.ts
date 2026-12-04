import { describe, expect, it } from 'vitest';
import { deltaE76 } from '../../../../src/engines/color/spaces/difference';

const lab = (l: number, a: number, b: number) => ({ space: 'lab' as const, l, a, b });
const valueOf = (result: ReturnType<typeof deltaE76>): number =>
  result.status === 'computed' ? result.value : Number.NaN;

describe('deltaE76', () => {
  it('returns zero for identical colors', () => {
    expect(valueOf(deltaE76(lab(50, 20, -10), lab(50, 20, -10)))).toBe(0);
  });

  it('measures a difference exclusively in L', () => {
    expect(valueOf(deltaE76(lab(0, 0, 0), lab(10, 0, 0)))).toBeCloseTo(10, 12);
  });

  it('measures a difference exclusively in a', () => {
    expect(valueOf(deltaE76(lab(0, 0, 0), lab(0, 10, 0)))).toBeCloseTo(10, 12);
  });

  it('measures a difference exclusively in b', () => {
    expect(valueOf(deltaE76(lab(0, 0, 0), lab(0, 0, 10)))).toBeCloseTo(10, 12);
  });

  it('computes the manually calculable 3-4-5 case', () => {
    expect(valueOf(deltaE76(lab(0, 0, 0), lab(3, 4, 0)))).toBe(5);
  });

  it('is symmetric', () => {
    const a = lab(53.24, 80.09, 67.2);
    const b = lab(32.3, 79.19, -107.86);
    expect(valueOf(deltaE76(a, b))).toBeCloseTo(valueOf(deltaE76(b, a)), 12);
  });

  it('is never negative', () => {
    expect(valueOf(deltaE76(lab(50, -100, -100), lab(50, 100, 100)))).toBeGreaterThan(0);
  });

  it('does not round prematurely', () => {
    expect(valueOf(deltaE76(lab(0.1, 0.2, 0.3), lab(0.4, 0.6, 0.3)))).toBeCloseTo(0.5, 14);
  });

  it('rejects non-finite components in either operand', () => {
    const first = deltaE76(lab(Number.NaN, 0, 0), lab(0, 0, 0));
    const second = deltaE76(lab(0, 0, 0), lab(0, Number.POSITIVE_INFINITY, 0));

    expect(first.status).toBe('rejected');
    expect(second.status).toBe('rejected');
    if (first.status !== 'rejected' || second.status !== 'rejected') return;
    expect(first.issues.map((issue) => issue.code)).toContain('color.non_finite_channel');
    expect(second.issues.map((issue) => issue.code)).toContain('color.non_finite_channel');
  });
});
