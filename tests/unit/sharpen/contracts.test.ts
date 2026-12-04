import { describe, expect, it } from 'vitest';
import { MAX_SHARPEN_RADIUS_PX, parseSharpenParams } from '../../../src/engines/sharpen/contracts';

const base = {
  sourceSpace: 'srgb' as const,
  targetSpace: 'srgb' as const,
  amount: 0.6,
  radiusPx: 1.2,
  threshold: 0.02,
  edgeProtection: 0.3,
  haloLimit: 0.08,
  noiseProtection: true,
};

describe('sharpening contracts', () => {
  it('accepts a fully explicit configuration', () => {
    const parsed = parseSharpenParams(base);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value).toEqual(base);
  });

  it('rejects invalid amount, radius, threshold, halo and space', () => {
    const cases = [
      { ...base, amount: -0.1 },
      { ...base, radiusPx: 0 },
      { ...base, radiusPx: MAX_SHARPEN_RADIUS_PX + 1 },
      { ...base, threshold: 1.1 },
      { ...base, edgeProtection: -0.1 },
      { ...base, haloLimit: 2 },
      { ...base, noiseProtection: 'yes' },
      { ...base, sourceSpace: 'cmyk' },
    ];
    for (const value of cases) expect(parseSharpenParams(value).ok).toBe(false);
  });

  it('reports the failing operation in every issue', () => {
    const parsed = parseSharpenParams({ ...base, radiusPx: 0 });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.issues[0]?.context.details).toMatchObject({ operation: 'radius' });
  });
});
