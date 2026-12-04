import { describe, expect, it } from 'vitest';
import {
  fullRange16Options,
  isFullRange16,
  U16_FULL_RANGE_MAX,
  U16_REDUCED_MAX,
} from '../../../src/engines/_shared/raster/u16-range';

describe('16-bit full-range policy', () => {
  it('declares both the full and reduced ranges', () => {
    expect(U16_FULL_RANGE_MAX).toBe(65535);
    expect(U16_REDUCED_MAX).toBe(32768);
  });

  it('produces one explicit option object for every 16-bit host call', () => {
    expect(fullRange16Options()).toEqual({ fullRange: true });
    expect(fullRange16Options()).not.toBe(fullRange16Options());
  });

  it('fails closed for a missing or false fullRange option', () => {
    expect(isFullRange16(fullRange16Options())).toBe(true);
    expect(isFullRange16({ fullRange: false })).toBe(false);
    expect(isFullRange16({})).toBe(false);
    expect(isFullRange16(undefined)).toBe(false);
  });
});
