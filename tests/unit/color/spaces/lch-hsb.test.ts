import { describe, expect, it } from 'vitest';
import { lchToHsb } from '../../../../src/engines/color/spaces/hsb';

const lch = (l: number, c: number, h: number | null) => ({ space: 'lch' as const, l, c, h });

describe('LCH to HSB through the approved colorimetric path', () => {
  it('converts a representable saturated LCH color', () => {
    const result = lchToHsb(lch(53.24, 104.16, 40));

    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color.h).toBeGreaterThanOrEqual(0);
    expect(result.color.h).toBeLessThan(2);
    expect(result.color.s).toBeCloseTo(1, 2);
    expect(result.color.b).toBeCloseTo(1, 2);
  });

  it('returns a discriminated out-of-gamut result for an unrepresentable LCH color', () => {
    const result = lchToHsb(lch(100, 150, 40));

    expect(result.status).toBe('out-of-gamut');
    expect(result).not.toHaveProperty('color');
    if (result.status !== 'out-of-gamut') return;
    expect(result.extended.space).toBe('rgb-linear-extended');
    expect(result.extended.overflow.length).toBeGreaterThan(0);
  });

  it('does not produce a clipped HSB from an out-of-gamut color', () => {
    const result = lchToHsb(lch(100, 150, 40));
    expect(result.status).toBe('out-of-gamut');
    expect(JSON.stringify(result)).not.toContain('"space":"hsb"');
  });

  it('keeps achromatic LCH behavior defined and consistent', () => {
    const black = lchToHsb(lch(0, 0, null));
    const white = lchToHsb(lch(100, 0, null));
    const grey = lchToHsb(lch(50, 0, null));

    for (const result of [black, white, grey]) expect(result.status).toBe('converted');
    if (
      black.status !== 'converted' ||
      white.status !== 'converted' ||
      grey.status !== 'converted'
    ) {
      return;
    }
    expect(black.color).toEqual({ space: 'hsb', h: 0, s: 0, b: 0 });
    expect(white.color.h).toBe(0);
    expect(white.color.s).toBe(0);
    // sRGB encode of 1 with the published constants is 0.9999999999999999.
    expect(white.color.b).toBeCloseTo(1, 12);
    expect(grey.color.h).toBe(0);
    expect(grey.color.s).toBeCloseTo(0, 9);
    expect(grey.color.b).toBeGreaterThan(0);
    expect(grey.color.b).toBeLessThan(1);
  });

  it('rejects non-finite LCH input through the existing diagnostic', () => {
    const result = lchToHsb(lch(Number.NaN, 0, null));
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(result.issues.map((issue) => issue.code)).toContain('color.non_finite_channel');
  });
});

describe('LCH->HSB neutral handling follows the source achromatic condition', () => {
  it('treats C=0 and C=1e-6 as achromatic', () => {
    for (const c of [0, 1e-6]) {
      const result = lchToHsb(lch(50, c, null));
      expect(result.status).toBe('converted');
      if (result.status !== 'converted') continue;
      expect(result.color.s).toBe(0);
      expect(result.color.h).toBe(0);
    }
  });

  it('does not collapse a chroma just above the LCH achromatic threshold', () => {
    const result = lchToHsb(lch(50, 2e-6, 30));
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color.s).toBeGreaterThan(0);
  });

  it('preserves small but real chroma', () => {
    const result = lchToHsb(lch(50, 0.01, 0));
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color.s).toBeGreaterThan(0);
    expect(result.color.h).toBeGreaterThanOrEqual(0);
  });

  it('keeps a normal chromatic result distinguishable from neutral', () => {
    const result = lchToHsb(lch(53.24, 104.16, 40));
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color.s).toBeGreaterThan(0.5);
    expect(result.color.h).toBeLessThan(2);
  });

  it('collapses only achromatic sources that leave tiny numeric RGB differences', () => {
    const achromatic = lchToHsb(lch(50, 0, null));
    expect(achromatic.status).toBe('converted');
    if (achromatic.status !== 'converted') return;
    expect(achromatic.color.s).toBe(0);
  });
});
