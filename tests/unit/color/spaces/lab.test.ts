import { describe, expect, it } from 'vitest';
import {
  CIELAB_EPSILON,
  CIELAB_KAPPA,
  D65_X,
  D65_Y,
  D65_Z,
} from '../../../../src/engines/color/spaces/constants';
import { labToXyz, xyzToLab } from '../../../../src/engines/color/spaces/lab';

const xyz = (x: number, y: number, z: number) => ({ space: 'xyz' as const, x, y, z });
const lab = (l: number, a: number, b: number) => ({ space: 'lab' as const, l, a, b });
const codes = (issues: readonly { code: string }[]) => issues.map((issue) => issue.code);

describe('XYZ <-> CIELAB', () => {
  it('maps D65 reference white to (100, 0, 0)', () => {
    const result = xyzToLab(xyz(D65_X, D65_Y, D65_Z));
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color.l).toBeCloseTo(100, 9);
    expect(result.color.a).toBeCloseTo(0, 9);
    expect(result.color.b).toBeCloseTo(0, 9);
  });

  it('maps black to (0, 0, 0)', () => {
    const result = xyzToLab(xyz(0, 0, 0));
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color).toEqual({ space: 'lab', l: 0, a: 0, b: 0 });
  });

  it('accepts finite negative XYZ and uses the linear branch', () => {
    const result = xyzToLab(xyz(-0.02, 0.5, 0.2));
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(Number.isFinite(result.color.l)).toBe(true);
    expect(result.color.a).toBeLessThan(0);
  });

  it('uses the linear branch exactly at epsilon', () => {
    const delta = Math.cbrt(CIELAB_EPSILON);
    const result = xyzToLab(
      xyz(D65_X * CIELAB_EPSILON, D65_Y * CIELAB_EPSILON, D65_Z * CIELAB_EPSILON),
    );

    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color.l).toBeCloseTo(116 * delta - 16, 12);
    expect(result.color.a).toBeCloseTo(0, 12);
    expect(result.color.b).toBeCloseTo(0, 12);
  });

  it('is continuous immediately below and above epsilon', () => {
    const below = xyzToLab(
      xyz(
        D65_X * (CIELAB_EPSILON - 1e-9),
        D65_Y * (CIELAB_EPSILON - 1e-9),
        D65_Z * (CIELAB_EPSILON - 1e-9),
      ),
    );
    const above = xyzToLab(
      xyz(
        D65_X * (CIELAB_EPSILON + 1e-9),
        D65_Y * (CIELAB_EPSILON + 1e-9),
        D65_Z * (CIELAB_EPSILON + 1e-9),
      ),
    );
    expect(below.status).toBe('converted');
    expect(above.status).toBe('converted');
    if (below.status !== 'converted' || above.status !== 'converted') return;
    expect(Math.abs(below.color.l - above.color.l)).toBeLessThan(1e-5);
  });

  it('round-trips XYZ through Lab, including negative and above-white values', () => {
    const samples = [
      xyz(0, 0, 0),
      xyz(D65_X, D65_Y, D65_Z),
      xyz(-0.02, 0.5, 0.2),
      xyz(1.2, 1.5, 1.1),
      xyz(0.1, 0.25, 0.4),
    ];
    for (const sample of samples) {
      const toLab = xyzToLab(sample);
      expect(toLab.status).toBe('converted');
      if (toLab.status !== 'converted') continue;
      const back = labToXyz(toLab.color);
      expect(back.status).toBe('converted');
      if (back.status !== 'converted') continue;
      expect(Math.abs(back.color.x - sample.x)).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(back.color.y - sample.y)).toBeLessThanOrEqual(1e-9);
      expect(Math.abs(back.color.z - sample.z)).toBeLessThanOrEqual(1e-9);
    }
  });

  it('maps (100, 0, 0) back to D65 and (0, 0, 0) back to black', () => {
    const white = labToXyz(lab(100, 0, 0));
    const black = labToXyz(lab(0, 0, 0));
    expect(white.status).toBe('converted');
    expect(black.status).toBe('converted');
    if (white.status !== 'converted' || black.status !== 'converted') return;
    expect(white.color.x).toBeCloseTo(D65_X, 9);
    expect(white.color.y).toBeCloseTo(D65_Y, 9);
    expect(white.color.z).toBeCloseTo(D65_Z, 9);
    expect(black.color).toEqual({ space: 'xyz', x: 0, y: 0, z: 0 });
  });

  it('does not restrict Lab to [0,100] or apply a gamut policy', () => {
    const result = labToXyz(lab(120, 50, -50));
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(Number.isFinite(result.color.x)).toBe(true);
    expect(result.color.y).toBeGreaterThan(1);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])('rejects non-finite XYZ %s', (value) => {
    const result = xyzToLab(xyz(value, 0.5, 0.2));
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(codes(result.issues)).toContain('color.non_finite_channel');
  });

  it('rejects non-finite Lab input', () => {
    const result = labToXyz(lab(Number.NaN, 0, 0));
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(codes(result.issues)).toContain('color.non_finite_channel');
  });

  it('declares the standard piecewise constants', () => {
    expect(CIELAB_EPSILON).toBeCloseTo((6 / 29) ** 3, 14);
    expect(CIELAB_KAPPA).toBeCloseTo(116 / (3 * (6 / 29) ** 2), 12);
  });
});
