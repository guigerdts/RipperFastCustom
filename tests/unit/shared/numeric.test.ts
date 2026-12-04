import { describe, expect, it } from 'vitest';
import {
  asRecord,
  clamp01,
  isFiniteNumber,
  isNonEmptyString,
  isNormalizedValue,
  quantiseU16,
} from '../../../src/engines/_shared/numeric/guards';

describe('shared numeric primitives', () => {
  it('rejects non-finite numbers, strings and booleans', () => {
    expect(isFiniteNumber(0)).toBe(true);
    expect(isFiniteNumber(Number.NaN)).toBe(false);
    expect(isFiniteNumber(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isFiniteNumber('1')).toBe(false);
    expect(isFiniteNumber(true)).toBe(false);
  });

  it('accepts only finite numbers inside [0, 1]', () => {
    expect(isNormalizedValue(0)).toBe(true);
    expect(isNormalizedValue(1)).toBe(true);
    expect(isNormalizedValue(0.5)).toBe(true);
    expect(isNormalizedValue(-0.001)).toBe(false);
    expect(isNormalizedValue(1.001)).toBe(false);
    expect(isNormalizedValue(Number.NaN)).toBe(false);
  });

  it('treats whitespace-only strings as empty', () => {
    expect(isNonEmptyString('x')).toBe(true);
    expect(isNonEmptyString('   ')).toBe(false);
    expect(isNonEmptyString(1)).toBe(false);
  });

  it('narrows plain objects but never arrays or null', () => {
    expect(asRecord({ a: 1 })).toEqual({ a: 1 });
    expect(asRecord([])).toBeUndefined();
    expect(asRecord(null)).toBeUndefined();
    expect(asRecord(1)).toBeUndefined();
  });

  it('clamps into [0, 1]', () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(2)).toBe(1);
    expect(clamp01(0.25)).toBe(0.25);
  });

  it('quantises with floor(x*65535+0.5), matching the halftone contract', () => {
    expect(quantiseU16(0)).toBe(0);
    expect(quantiseU16(0.5)).toBe(32768);
    expect(quantiseU16(1)).toBe(65535);
  });

  it('fails closed on a non-finite value', () => {
    expect(() => quantiseU16(Number.NaN)).toThrow(/finite/);
    expect(() => quantiseU16(Number.POSITIVE_INFINITY)).toThrow(/finite/);
  });
});
