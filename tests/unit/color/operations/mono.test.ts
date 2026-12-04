import { describe, expect, it } from 'vitest';
import { toMonochrome, type MonoWeights } from '../../../../src/engines/color/operations/mono';

const rgb = (r: number, g: number, b: number) => ({ space: 'rgb' as const, r, g, b });
const weights = (overrides: Partial<MonoWeights> = {}): MonoWeights => ({
  red: 0,
  yellow: 0,
  green: 0,
  cyan: 0,
  blue: 0,
  magenta: 0,
  constant: 0,
  ...overrides,
});
const codes = (issues: readonly { code: string }[]) => issues.map((issue) => issue.code);

describe('toMonochrome', () => {
  it('produces the arithmetic mean when all six weights are equal', () => {
    const result = toMonochrome(
      rgb(0.2, 0.4, 0.6),
      weights({
        red: 1,
        yellow: 1,
        green: 1,
        cyan: 1,
        blue: 1,
        magenta: 1,
      }),
    );

    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color).toEqual({ space: 'rgb', r: 0.4, g: 0.4, b: 0.4 });
  });

  it.each([
    ['red', { red: 1 }, (...v: number[]) => v[0] ?? 0],
    ['green', { green: 1 }, (...v: number[]) => v[1] ?? 0],
    ['blue', { blue: 1 }, (...v: number[]) => v[2] ?? 0],
    ['yellow', { yellow: 1 }, (...v: number[]) => ((v[0] ?? 0) + (v[1] ?? 0)) / 2],
    ['cyan', { cyan: 1 }, (...v: number[]) => ((v[1] ?? 0) + (v[2] ?? 0)) / 2],
    ['magenta', { magenta: 1 }, (...v: number[]) => ((v[0] ?? 0) + (v[2] ?? 0)) / 2],
  ] as const)('applies the %s weight family', (_label, override, expected) => {
    const input = rgb(0.2, 0.5, 0.8);
    const result = toMonochrome(input, weights(override));

    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    const value = expected(input.r, input.g, input.b);
    expect(result.color.r).toBeCloseTo(value, 12);
    expect(result.color.g).toBeCloseTo(value, 12);
    expect(result.color.b).toBeCloseTo(value, 12);
  });

  it('rejects a zero total weight with the dedicated diagnostic', () => {
    const result = toMonochrome(rgb(0.2, 0.4, 0.6), weights());
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(codes(result.issues)).toContain('color.mono_weights_invalid');
  });

  it.each([
    ['red', { red: -1, green: 1 }],
    ['yellow', { yellow: -1, green: 1 }],
    ['green', { green: -1, red: 1 }],
    ['cyan', { cyan: -1, green: 1 }],
    ['blue', { blue: -1, green: 1 }],
    ['magenta', { magenta: -1, green: 1 }],
  ] as const)('rejects a negative %s weight', (_channel, override) => {
    const result = toMonochrome(rgb(0.2, 0.4, 0.6), weights(override));
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(codes(result.issues)).toContain('color.channel_out_of_range');
  });

  it('rejects non-finite weights', () => {
    const result = toMonochrome(rgb(0.2, 0.4, 0.6), weights({ red: Number.NaN, green: 1 }));
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(codes(result.issues)).toContain('color.non_finite_channel');
  });

  it('accepts constant at both declared limits', () => {
    const low = toMonochrome(rgb(0, 0, 0), weights({ red: 1, constant: -1 }));
    const high = toMonochrome(rgb(0, 0, 0), weights({ red: 1, constant: 1 }));
    expect(low.status).toBe('out-of-gamut');
    if (low.status === 'out-of-gamut') {
      expect(low.extended.space).toBe('rgb-extended');
      expect(low.extended.r).toBe(-1);
    }
    expect(high.status).toBe('converted');
  });

  it('rejects constant outside [-1,1]', () => {
    for (const constant of [-1.1, 1.1]) {
      const result = toMonochrome(rgb(0.5, 0.5, 0.5), weights({ red: 1, constant }));
      expect(result.status).toBe('rejected');
      if (result.status !== 'rejected') return;
      expect(codes(result.issues)).toContain('color.channel_out_of_range');
    }
  });

  it('returns a discriminated out-of-gamut result without clipping', () => {
    const result = toMonochrome(rgb(1, 0, 0), weights({ red: 1, constant: 1 }));
    expect(result.status).toBe('out-of-gamut');
    expect(result).not.toHaveProperty('color');
    if (result.status !== 'out-of-gamut') return;
    expect(result.extended.space).toBe('rgb-extended');
    expect(result.extended.r).toBe(2);
    expect(result.extended.overflow).toEqual(['r', 'g', 'b']);
  });

  it('is a no-op only for equal weights, constant zero and neutral input', () => {
    const equal = weights({ red: 1, yellow: 1, green: 1, cyan: 1, blue: 1, magenta: 1 });
    const neutral = toMonochrome(rgb(0.3, 0.3, 0.3), equal);
    expect(neutral.status).toBe('converted');
    if (neutral.status !== 'converted') return;
    expect(neutral.color).toEqual(rgb(0.3, 0.3, 0.3));

    const nonNeutral = toMonochrome(rgb(0.2, 0.4, 0.6), equal);
    expect(nonNeutral.status).toBe('converted');
    if (nonNeutral.status !== 'converted') return;
    expect(nonNeutral.color).not.toEqual(rgb(0.2, 0.4, 0.6));
  });

  it('rejects an invalid RGB input', () => {
    const result = toMonochrome({ space: 'cmyk', c: 0, m: 0, y: 0, k: 1 }, weights({ red: 1 }));
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(codes(result.issues)).toContain('color.unknown_space');
  });
});
