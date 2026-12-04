import { describe, expect, it } from 'vitest';
import { convertColor, validateColorValue, type RgbColor } from '../../../../src/engines/color';
import {
  D65_X,
  D65_Y,
  D65_Z,
  RGB_TO_XYZ_D65,
} from '../../../../src/engines/color/spaces/constants';
import {
  RGB_XYZ_ROUND_TRIP_TOLERANCE,
  rgbToXyz,
  xyzToRgb,
} from '../../../../src/engines/color/spaces/xyz';

const rgb = (r: number, g: number, b: number): RgbColor => ({ space: 'rgb', r, g, b });
const xyz = (x: number, y: number, z: number) => ({ space: 'xyz' as const, x, y, z });

function codes(issues: readonly { code: string }[]): string[] {
  return issues.map((issue) => issue.code);
}

describe('RGB <-> XYZ', () => {
  it('maps black exactly', () => {
    const result = rgbToXyz(rgb(0, 0, 0));
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color).toEqual({ space: 'xyz', x: 0, y: 0, z: 0 });
  });

  it('maps white to D65 reference white', () => {
    const result = rgbToXyz(rgb(1, 1, 1));
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color.x).toBeCloseTo(D65_X, 6);
    expect(result.color.y).toBeCloseTo(D65_Y, 6);
    expect(result.color.z).toBeCloseTo(D65_Z, 6);
  });

  it.each([
    [rgb(1, 0, 0), [0.4124564, 0.2126729, 0.0193339]],
    [rgb(0, 1, 0), [0.3575761, 0.7151522, 0.119192]],
    [rgb(0, 0, 1), [0.1804375, 0.072175, 0.9503041]],
  ] as const)('maps the sRGB primary %j through the frozen matrix', (input, expected) => {
    const result = rgbToXyz(input);
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect([result.color.x, result.color.y, result.color.z]).toEqual(expected);
  });

  it('declares the measured round-trip tolerance', () => {
    // Worst case with the frozen seven-decimal matrices: pure red -> green
    // component with an absolute error of 1.703028e-6.
    expect(RGB_XYZ_ROUND_TRIP_TOLERANCE).toBe(2e-6);
  });

  it('round-trips in-gamut RGB within the declared 2e-6 tolerance', () => {
    for (const r of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
      for (const g of [0, 0.25, 0.5, 1]) {
        for (const b of [0, 0.5, 1]) {
          const converted = rgbToXyz(rgb(r, g, b));
          expect(converted.status).toBe('converted');
          if (converted.status !== 'converted') continue;

          const back = xyzToRgb(converted.color);
          expect(back.status).toBe('converted');
          if (back.status !== 'converted') continue;
          expect(Math.abs(back.color.r - r)).toBeLessThanOrEqual(RGB_XYZ_ROUND_TRIP_TOLERANCE);
          expect(Math.abs(back.color.g - g)).toBeLessThanOrEqual(RGB_XYZ_ROUND_TRIP_TOLERANCE);
          expect(Math.abs(back.color.b - b)).toBeLessThanOrEqual(RGB_XYZ_ROUND_TRIP_TOLERANCE);
        }
      }
    }
  });

  it('accepts finite negative XYZ and reports an out-of-gamut result, never a rejection', () => {
    const result = xyzToRgb(xyz(-0.01, 0.5, 0.2));

    expect(result.status).toBe('out-of-gamut');
    if (result.status !== 'out-of-gamut') return;
    expect(result.extended.space).toBe('rgb-linear-extended');
    expect(result.extended.r).toBeLessThan(0);
    expect(result.extended.overflow).toContain('r');
    expect(codes(result.issues)).toContain('color.gamut_exceeded');
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects non-finite XYZ %s with the existing diagnostic code',
    (value) => {
      const result = xyzToRgb(xyz(value, 0.5, 0.2));

      expect(result.status).toBe('rejected');
      if (result.status !== 'rejected') return;
      expect(codes(result.issues)).toContain('color.non_finite_channel');
    },
  );

  it('reports XYZ above unit white as out-of-gamut without clipping', () => {
    const result = xyzToRgb(xyz(1, 1, 1));

    expect(result.status).toBe('out-of-gamut');
    if (result.status !== 'out-of-gamut') return;
    expect(result.extended.space).toBe('rgb-linear-extended');
    expect(result.extended.r).toBeGreaterThan(1);
    expect(result.extended.r).toBeCloseTo(1.2047843, 6);
    expect(result.extended.overflow).toContain('r');
  });

  it('does not silently clip: the extended carrier keeps the linear matrix result', () => {
    const result = xyzToRgb(xyz(1, 1, 1));
    expect(result.status).toBe('out-of-gamut');
    if (result.status !== 'out-of-gamut') return;

    expect(result.extended).toMatchObject({
      space: 'rgb-linear-extended',
      gamut: 'out',
      r: expect.any(Number),
      g: expect.any(Number),
      b: expect.any(Number),
    });
    expect(result.extended.r).not.toBe(1);
  });

  it('rejects a non-RGB input to rgbToXyz using the existing validation', () => {
    const result = rgbToXyz({ space: 'cmyk', c: 0, m: 0, y: 0, k: 1 });
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(codes(result.issues)).toContain('color.unknown_space');
  });

  it('keeps the historical RGB to CMYK behaviour unchanged', () => {
    const result = convertColor({ source: rgb(1, 0, 0), target: 'cmyk' });
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color).toEqual({ space: 'cmyk', c: 0, m: 1, y: 1, k: 0 });
    expect(result.transform.id).toBe('device-rgb-cmyk');
  });

  it('keeps out-of-range RGB validation unchanged', () => {
    expect(codes(validateColorValue(rgb(1.2, 0, 0)))).toContain('color.channel_out_of_range');
  });
});

describe('XYZ->RGB gamut boundary diagnostics', () => {
  // Build an XYZ input from a desired LINEAR RGB using the published matrix.
  // This constructs the fixture; it does not restate the assertion.
  const xyzFromLinear = (r: number, g: number, b: number) => {
    const linear = [r, g, b];
    const row = (index: number) => RGB_TO_XYZ_D65[index] ?? [];
    const dot = (index: number) =>
      linear.reduce((sum, value, channel) => sum + (row(index)[channel] ?? 0) * value, 0);
    return xyz(dot(0), dot(1), dot(2));
  };

  it('leaves exact zero and exact one targets free of boundary diagnostics', () => {
    const black = xyzToRgb(xyz(0, 0, 0));
    expect(black.status).toBe('converted');
    if (black.status !== 'converted') return;
    expect([black.color.r, black.color.g, black.color.b]).toEqual([0, 0, 0]);
    expect(black.issues).toEqual([]);

    const white = xyzToRgb(xyzFromLinear(1, 1, 1));
    expect(white.status).toBe('converted');
    if (white.status !== 'converted') return;
    expect(white.color.r).toBeCloseTo(1, 6);
  });

  it('reports a slightly negative linear component as normalized numerical noise', () => {
    const result = xyzToRgb(xyzFromLinear(-5e-7, 0.5, 0.5));
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color.r).toBe(0);
    expect(codes(result.issues)).toContain('color.gamut_boundary_normalized');
    expect(result.issues[0]?.context.channel).toBe('r');
  });

  it('reports a slightly above-one linear component as normalized numerical noise', () => {
    const result = xyzToRgb(xyzFromLinear(1 + 5e-7, 0.5, 0.5));
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    // srgbEncode(1) with the published constants is 0.9999999999999999.
    expect(result.color.r).toBeCloseTo(1, 12);
    expect(codes(result.issues)).toContain('color.gamut_boundary_normalized');
  });

  it('keeps a clearly out-of-gamut component in the extended carrier', () => {
    const result = xyzToRgb(xyzFromLinear(-0.5, 0.5, 0.5));
    expect(result.status).toBe('out-of-gamut');
    if (result.status !== 'out-of-gamut') return;
    expect(result.extended.r).toBeLessThan(0);
    expect(codes(result.issues)).toContain('color.gamut_exceeded');
    expect(codes(result.issues)).not.toContain('color.gamut_boundary_normalized');
  });

  it('distinguishes numerical normalization from a real gamut failure', () => {
    const noise = xyzToRgb(xyzFromLinear(-5e-7, 0.5, 0.5));
    const real = xyzToRgb(xyzFromLinear(-0.5, 0.5, 0.5));

    expect(noise.status).toBe('converted');
    expect(real.status).toBe('out-of-gamut');
    expect(codes(noise.status === 'converted' ? noise.issues : [])).not.toEqual(
      codes(real.status === 'out-of-gamut' ? real.issues : []),
    );
  });
});
