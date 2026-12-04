import { describe, expect, it } from 'vitest';
import { haloClamp } from '../../../src/engines/sharpen/halo';
import { edgeMask, noiseGate } from '../../../src/engines/sharpen/masks';
import { unsharpMask } from '../../../src/engines/sharpen/usm';

describe('unsharp mask detail', () => {
  const options = { amount: 1, threshold: 0, noiseProtection: false };

  it('adds amount times the local detail', () => {
    expect(unsharpMask(0.8, 0.5, options)).toBeCloseTo(1.1, 12);
    expect(unsharpMask(0.8, 0.5, { ...options, amount: 0.5 })).toBeCloseTo(0.95, 12);
  });

  it('skips detail below the threshold', () => {
    expect(unsharpMask(0.8, 0.5, { ...options, threshold: 0.5 })).toBe(0.8);
  });

  it('softens detail near the threshold when noise protection is enabled', () => {
    expect(
      unsharpMask(0.8, 0.5, { ...options, threshold: 0.2, noiseProtection: true }),
    ).toBeCloseTo(0.95, 12);
  });
});

describe('tone protection masks', () => {
  const plane = new Float64Array([0.5, 0.5, 0.5, 0.5, 0.9, 0.5, 0.5, 0.5, 0.5]);

  it('returns full strength on uniform regions', () => {
    expect(edgeMask(plane, 3, 3, 0, 0, 1)).toBe(1);
  });

  it('attenuates strong luminance gradients', () => {
    expect(edgeMask(plane, 3, 3, 1, 1, 0)).toBe(1);
    expect(edgeMask(plane, 3, 3, 1, 1, 0.5)).toBeCloseTo(0.8, 12);
  });

  it('softens contrast only near the noise threshold', () => {
    expect(noiseGate(0.01, 0.02, true)).toBe(0);
    expect(noiseGate(0.05, 0.02, false)).toBe(1);
    expect(noiseGate(0.03, 0.02, true)).toBeCloseTo(0.5, 12);
  });
});

describe('halo suppression', () => {
  const plane = new Float64Array([0.3, 0.3, 0.3, 0.3, 0.2, 0.3, 0.3, 0.3, 0.3]);

  it('clamps overshoot to local min/max plus the declared allowance', () => {
    expect(haloClamp(0.9, plane, 3, 3, 1, 1, 1, 0.05)).toBeCloseTo(0.35, 12);
    expect(haloClamp(0.25, plane, 3, 3, 1, 1, 1, 0.05)).toBe(0.25);
  });

  it('rejects invalid halo limits', () => {
    expect(() => haloClamp(0.5, plane, 3, 3, 1, 1, 1, -0.1)).toThrow(/halo/i);
  });
});
