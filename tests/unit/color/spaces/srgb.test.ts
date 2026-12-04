import { describe, expect, it } from 'vitest';
import {
  SRGB_DECODE_THRESHOLD,
  SRGB_EPSILON,
} from '../../../../src/engines/color/spaces/constants';
import { srgbDecode, srgbEncode } from '../../../../src/engines/color/spaces/srgb';

describe('sRGB transfer functions', () => {
  it('maps the endpoints exactly', () => {
    expect(srgbDecode(0)).toBe(0);
    expect(srgbDecode(1)).toBe(1);
    expect(srgbEncode(0)).toBe(0);
    expect(srgbEncode(1)).toBeCloseTo(1, 14);
  });

  it('uses the linear branch at and below the decode threshold', () => {
    expect(srgbDecode(SRGB_DECODE_THRESHOLD)).toBeCloseTo(SRGB_DECODE_THRESHOLD / 12.92, 14);
  });

  it('is continuous immediately above the decode threshold', () => {
    const justAbove = SRGB_DECODE_THRESHOLD + 1e-9;
    // The published rounded constants make the two branches differ by ~1e-8.
    expect(Math.abs(srgbDecode(justAbove) - srgbDecode(SRGB_DECODE_THRESHOLD))).toBeLessThan(1e-6);
    expect(srgbDecode(justAbove)).toBeCloseTo(SRGB_DECODE_THRESHOLD / 12.92, 6);
  });

  it('uses the linear branch at and below the encode threshold', () => {
    expect(srgbEncode(SRGB_EPSILON)).toBeCloseTo(12.92 * SRGB_EPSILON, 14);
  });

  it('is continuous immediately above the encode threshold', () => {
    const justAbove = SRGB_EPSILON + 1e-9;
    // The rounded published constants produce a ~1e-8 branch discontinuity.
    // It is documented, not hidden by clamping or by moving the threshold.
    expect(Math.abs(srgbEncode(justAbove) - srgbEncode(SRGB_EPSILON))).toBeLessThan(1e-6);
    expect(srgbEncode(justAbove)).toBeCloseTo(12.92 * SRGB_EPSILON, 6);
  });

  it('round-trips within 1e-12 across the domain', () => {
    for (let i = 0; i <= 100; i += 1) {
      const linear = i / 100;
      expect(srgbDecode(srgbEncode(linear))).toBeCloseTo(linear, 12);
    }
    for (const nearBlack of [1e-7, 1e-5, 0.0031307, 0.0031309]) {
      expect(srgbDecode(srgbEncode(nearBlack))).toBeCloseTo(nearBlack, 12);
    }
  });

  it('is strictly monotone', () => {
    let previousEncoded = -1;
    let previousLinear = -1;
    for (let i = 0; i <= 100; i += 1) {
      const encoded = i / 100;
      const linear = srgbDecode(encoded);
      expect(linear).toBeGreaterThan(previousEncoded);
      previousEncoded = linear;

      const roundTripped = srgbEncode(linear);
      expect(roundTripped).toBeGreaterThan(previousLinear);
      previousLinear = roundTripped;
    }
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -0.1, 1.1])(
    'rejects invalid encoded input %s',
    (value) => {
      expect(() => srgbDecode(value)).toThrow(RangeError);
    },
  );

  it.each([Number.NaN, Number.NEGATIVE_INFINITY, -0.1, 1.1])(
    'rejects invalid linear input %s',
    (value) => {
      expect(() => srgbEncode(value)).toThrow(RangeError);
    },
  );

  it('rejects non-numeric input', () => {
    expect(() => srgbDecode('0.5' as unknown as number)).toThrow(RangeError);
  });
});
