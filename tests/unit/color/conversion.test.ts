import { describe, expect, it } from 'vitest';
import {
  COLOR_ENGINE_VERSION,
  convertColor,
  validateColorValue,
  type CmykColor,
  type ColorConversionRequest,
  type ColorConversionResult,
  type ColorSpace,
  type RgbColor,
} from '../../../src/engines/color';

const TOLERANCE = 1e-12;

function expectClose(actual: number, expected: number): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(TOLERANCE);
}

function asRgb(result: ColorConversionResult): RgbColor {
  if (result.status !== 'converted' || result.color.space !== 'rgb') {
    throw new Error(`expected a converted RGB color, got ${result.status}`);
  }
  return result.color;
}

function asCmyk(result: ColorConversionResult): CmykColor {
  if (result.status !== 'converted' || result.color.space !== 'cmyk') {
    throw new Error(`expected a converted CMYK color, got ${result.status}`);
  }
  return result.color;
}

function codes(result: ColorConversionResult): string[] {
  return result.issues.map((issue) => issue.code);
}

function rgb(r: number, g: number, b: number): RgbColor {
  return { space: 'rgb', r, g, b };
}

function cmyk(c: number, m: number, y: number, k: number): CmykColor {
  return { space: 'cmyk', c, m, y, k };
}

describe('device RGB -> CMYK reference values', () => {
  const cases: ReadonlyArray<readonly [RgbColor, readonly [number, number, number, number]]> = [
    [rgb(1, 1, 1), [0, 0, 0, 0]],
    [rgb(0, 0, 0), [0, 0, 0, 1]],
    [rgb(1, 0, 0), [0, 1, 1, 0]],
    [rgb(0, 1, 0), [1, 0, 1, 0]],
    [rgb(0, 0, 1), [1, 1, 0, 0]],
    [rgb(1, 1, 0), [0, 0, 1, 0]],
    [rgb(0, 1, 1), [1, 0, 0, 0]],
    [rgb(1, 0, 1), [0, 1, 0, 0]],
    [rgb(0.5, 0.5, 0.5), [0, 0, 0, 0.5]],
    [rgb(0.2, 0.4, 0.6), [2 / 3, 1 / 3, 0, 0.4]],
  ];

  for (const [source, expected] of cases) {
    it(`converts ${JSON.stringify(source)}`, () => {
      const result = asCmyk(convertColor({ source, target: 'cmyk' }));
      expectClose(result.c, expected[0]);
      expectClose(result.m, expected[1]);
      expectClose(result.y, expected[2]);
      expectClose(result.k, expected[3]);
    });
  }
});

describe('device CMYK -> RGB reference values', () => {
  const cases: ReadonlyArray<readonly [CmykColor, readonly [number, number, number]]> = [
    [cmyk(0, 0, 0, 0), [1, 1, 1]],
    [cmyk(0, 0, 0, 1), [0, 0, 0]],
    [cmyk(1, 1, 1, 0), [0, 0, 0]],
    [cmyk(1, 1, 1, 1), [0, 0, 0]],
    [cmyk(0.2, 0.4, 0.6, 0.1), [0.72, 0.54, 0.36]],
  ];

  for (const [source, expected] of cases) {
    it(`converts ${JSON.stringify(source)}`, () => {
      const result = asRgb(convertColor({ source, target: 'rgb' }));
      expectClose(result.r, expected[0]);
      expectClose(result.g, expected[1]);
      expectClose(result.b, expected[2]);
    });
  }
});

describe('round-trip precision', () => {
  it('recovers every RGB sample without rounding', () => {
    const samples: readonly RgbColor[] = [
      rgb(0, 0, 0),
      rgb(1, 1, 1),
      rgb(1 / 3, 1 / 7, 1 / 11),
      rgb(0.123456789, 0.987654321, 0.5),
      rgb(0.999999999, 0.000000001, 0.42),
    ];

    for (const source of samples) {
      const forward = asCmyk(convertColor({ source, target: 'cmyk' }));
      const back = asRgb(convertColor({ source: forward, target: 'rgb' }));
      expectClose(back.r, source.r);
      expectClose(back.g, source.g);
      expectClose(back.b, source.b);
    }
  });
});

describe('transform provenance', () => {
  it('labels RGB <-> CMYK as a device approximation, never ICC', () => {
    const result = convertColor({ source: rgb(0.2, 0.4, 0.6), target: 'cmyk' });
    if (result.status !== 'converted') throw new Error('expected a conversion');
    expect(result.transform).toEqual({
      id: 'device-rgb-cmyk',
      version: COLOR_ENGINE_VERSION,
      colorimetry: 'device-approximation',
      icc: false,
    });
    expect(result.issues).toEqual([]);
  });

  it('labels an identity conversion as identity with no colorimetry', () => {
    const source = rgb(0.2, 0.4, 0.6);
    const result = convertColor({ source, target: 'rgb' });
    if (result.status !== 'converted') throw new Error('expected a conversion');
    expect(result.transform).toEqual({
      id: 'identity',
      version: COLOR_ENGINE_VERSION,
      colorimetry: 'none',
      icc: false,
    });
    expect(result.color).toEqual(source);
  });
});

describe('spot inks', () => {
  const spot = { space: 'spot', inkName: 'spot-orange', tint: 0.4 } as const;

  it('preserves identity and tint on an identity conversion', () => {
    const result = convertColor({ source: spot, target: 'spot' });
    if (result.status !== 'converted') throw new Error('expected a conversion');
    expect(result.color).toEqual(spot);
    expect(result.transform.id).toBe('identity');
  });

  it('refuses spot -> CMYK instead of guessing', () => {
    const result = convertColor({ source: spot, target: 'cmyk' });
    expect(result.status).toBe('rejected');
    expect(codes(result)).toEqual(['color.spot_conversion_unsupported']);
  });

  it('refuses spot -> RGB', () => {
    expect(codes(convertColor({ source: spot, target: 'rgb' }))).toEqual([
      'color.spot_conversion_unsupported',
    ]);
  });

  it('refuses process -> spot without an ink identity', () => {
    expect(codes(convertColor({ source: rgb(0.1, 0.2, 0.3), target: 'spot' }))).toEqual([
      'color.spot_conversion_unsupported',
    ]);
  });

  it('rejects a blank ink identity and an out-of-range tint', () => {
    expect(
      codes(convertColor({ source: { space: 'spot', inkName: '  ', tint: 0.5 }, target: 'spot' })),
    ).toEqual(['color.spot_identity_missing']);
    expect(
      codes(convertColor({ source: { space: 'spot', inkName: 'ink', tint: 1.2 }, target: 'spot' })),
    ).toEqual(['color.spot_tint_invalid']);
  });
});

describe('invalid input is rejected, never clamped', () => {
  it('rejects out-of-range channels without producing a color', () => {
    const result = convertColor({ source: rgb(1.2, -0.1, 0.5), target: 'cmyk' });
    expect(result.status).toBe('rejected');
    expect(codes(result)).toEqual(['color.channel_out_of_range', 'color.channel_out_of_range']);
    expect('color' in result).toBe(false);
  });

  it('rejects NaN and Infinity', () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const result = convertColor({ source: rgb(value, 0, 0), target: 'cmyk' });
      expect(codes(result)).toEqual(['color.non_finite_channel']);
    }
  });

  it('rejects an unknown source space and target', () => {
    const source = { space: 'not-a-space' } as unknown as RgbColor;
    expect(codes(convertColor({ source, target: 'rgb' }))).toEqual(['color.unknown_space']);
    const request = {
      source: rgb(0, 0, 0),
      target: 'not-a-space',
    } as unknown as ColorConversionRequest;
    expect(codes(convertColor(request))).toEqual(['color.unsupported_target']);
  });

  it('validates a value without converting it', () => {
    expect(validateColorValue(rgb(0, 0.5, 1))).toEqual([]);
    expect(
      validateColorValue({ space: 'cmyk', c: 0, m: 0, y: 0, k: 2 }).map((i) => i.code),
    ).toEqual(['color.channel_out_of_range']);
  });
});

describe('purity', () => {
  it('does not mutate a frozen source and is deterministic', () => {
    const source = Object.freeze(rgb(0.2, 0.4, 0.6));
    const request: ColorConversionRequest = { source, target: 'cmyk' };
    const first = convertColor(request);
    const second = convertColor(request);
    expect(source).toEqual(rgb(0.2, 0.4, 0.6));
    expect(first).toEqual(second);
  });

  it('exposes the RGB, CMYK and spot spaces', () => {
    const spaces: readonly ColorSpace[] = ['rgb', 'cmyk', 'spot'];
    expect(spaces).toHaveLength(3);
  });
});
