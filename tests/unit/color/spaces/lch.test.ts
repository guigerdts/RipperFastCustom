import { describe, expect, it } from 'vitest';
import {
  LCH_ACHROMATIC_THRESHOLD,
  labToLch,
  lchToLab,
  normalizeHue,
} from '../../../../src/engines/color/spaces/lch';

const lab = (l: number, a: number, b: number) => ({ space: 'lab' as const, l, a, b });
const lch = (l: number, c: number, h: number | null) => ({ space: 'lch' as const, l, c, h });
const codes = (issues: readonly { code: string }[]) => issues.map((issue) => issue.code);

describe('CIELAB <-> LCH', () => {
  it('declares the achromatic threshold', () => {
    expect(LCH_ACHROMATIC_THRESHOLD).toBe(1e-6);
  });

  it('normalizes hue into [0,360)', () => {
    expect(normalizeHue(0)).toBe(0);
    expect(normalizeHue(360)).toBe(0);
    expect(normalizeHue(-90)).toBe(270);
    expect(normalizeHue(450)).toBe(90);
    expect(normalizeHue(720.5)).toBeCloseTo(0.5, 12);
  });

  it('maps neutral Lab to a null hue', () => {
    for (const color of [lab(100, 0, 0), lab(0, 0, 0), lab(50, 0, 0)]) {
      const result = labToLch(color);
      expect(result.status).toBe('converted');
      if (result.status !== 'converted') return;
      expect(result.color.c).toBe(0);
      expect(result.color.h).toBeNull();
    }
  });

  it('uses null hue exactly at and below the achromatic threshold', () => {
    const atThreshold = labToLch(lab(50, 1e-7, 0));
    const aboveThreshold = labToLch(lab(50, 2e-6, 0));
    expect(atThreshold.status).toBe('converted');
    expect(aboveThreshold.status).toBe('converted');
    if (atThreshold.status !== 'converted' || aboveThreshold.status !== 'converted') return;
    expect(atThreshold.color.h).toBeNull();
    expect(aboveThreshold.color.h).toBe(0);
  });

  it('converts a null hue back to a=b=0', () => {
    const result = lchToLab(lch(50, 12, null));
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color.a).toBe(0);
    expect(result.color.b).toBe(0);
    expect(result.color.l).toBe(50);
  });

  it('round-trips non-achromatic Lab through LCH', () => {
    for (const color of [
      lab(53.24, 80.09, 67.2),
      lab(32.3, 79.19, -107.86),
      lab(87.73, -86.18, 83.18),
    ]) {
      const toLch = labToLch(color);
      expect(toLch.status).toBe('converted');
      if (toLch.status !== 'converted') continue;
      const back = lchToLab(toLch.color);
      expect(back.status).toBe('converted');
      if (back.status !== 'converted') continue;
      expect(Math.abs(back.color.l - color.l)).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(back.color.a - color.a)).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(back.color.b - color.b)).toBeLessThanOrEqual(1e-9);
    }
  });

  it('is invariant to hue normalization when converting to Lab', () => {
    const angles = [-90, 270, 630];
    const values = angles.map((angle) => {
      const result = lchToLab(lch(50, 40, angle));
      expect(result.status).toBe('converted');
      return result.status === 'converted' ? result.color : null;
    });
    for (const value of values.slice(1)) {
      expect(value?.a).toBeCloseTo(values[0]?.a ?? 0, 9);
      expect(value?.b).toBeCloseTo(values[0]?.b ?? 0, 9);
    }
  });

  it('uses LCH hue references, not HSB hue references', () => {
    // HSB primaries are red 0°, green 120°, blue 240° by definition.
    // LCH references below are derived from D65 CIELAB and must stay separate.
    const red = labToLch(lab(53.24, 80.09, 67.2));
    const green = labToLch(lab(87.73, -86.18, 83.18));
    const blue = labToLch(lab(32.3, 79.19, -107.86));
    expect(red.status && green.status && blue.status).toBe('converted');
    if (red.status !== 'converted' || green.status !== 'converted' || blue.status !== 'converted')
      return;

    expect(red.color.h ?? -1).toBeGreaterThan(30);
    expect(red.color.h ?? -1).toBeLessThan(50);
    expect(green.color.h ?? -1).toBeGreaterThan(130);
    expect(green.color.h ?? -1).toBeLessThan(145);
    expect(blue.color.h ?? -1).toBeGreaterThan(300);
    expect(blue.color.h ?? -1).toBeLessThan(315);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])('rejects non-finite Lab input %s', (value) => {
    const result = labToLch(lab(value, 0, 0));
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(codes(result.issues)).toContain('color.non_finite_channel');
  });

  it('rejects non-finite LCH hue and negative chroma', () => {
    const badHue = lchToLab(lch(50, 10, Number.NaN));
    const badChroma = lchToLab(lch(50, -1, 0));
    expect(badHue.status).toBe('rejected');
    expect(badChroma.status).toBe('rejected');
    if (badHue.status !== 'rejected' || badChroma.status !== 'rejected') return;
    expect(codes(badHue.issues)).toContain('color.non_finite_channel');
    expect(codes(badChroma.issues)).toContain('color.channel_out_of_range');
  });
});
