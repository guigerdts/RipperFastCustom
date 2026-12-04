import { describe, expect, it } from 'vitest';
import { parseColorStageParams } from '../../../../src/engines/color/stages/contracts';

const base = {
  sourceSpace: 'srgb',
  targetSpace: 'srgb',
  conversion: null,
  mono: null,
  balance: null,
  gamut: { mode: 'reject' },
};

const mono = {
  red: 1,
  yellow: 1,
  green: 1,
  cyan: 1,
  blue: 1,
  magenta: 1,
  constant: 0,
};

describe('color stage contracts', () => {
  it('accepts a fully explicit identity configuration', () => {
    const parsed = parseColorStageParams(base);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value).toEqual(base);
  });

  it('accepts declared conversion targets and real operations', () => {
    for (const target of ['rgb', 'xyz', 'lab', 'lch', 'hsb']) {
      const parsed = parseColorStageParams({
        ...base,
        conversion: { target },
        mono,
        balance: {
          mode: 'manual',
          gain: [1, 1, 1],
          offset: [0, 0, 0],
          gamma: [1, 1, 1],
          temperature: 0,
          tint: 0,
        },
      });
      expect(parsed.ok).toBe(true);
    }
  });

  it('rejects unknown spaces, conversion targets and gamut policies', () => {
    expect(parseColorStageParams({ ...base, sourceSpace: 'cmyk' }).ok).toBe(false);
    expect(parseColorStageParams({ ...base, conversion: { target: 'cmyk' } }).ok).toBe(false);
    expect(parseColorStageParams({ ...base, gamut: { mode: 'clip' } }).ok).toBe(false);
    expect(parseColorStageParams({ ...base, gamut: { mode: 'clip', acknowledged: true } }).ok).toBe(
      true,
    );
    expect(parseColorStageParams({ ...base, gamut: { mode: 'preserve-f32' } }).ok).toBe(true);
  });

  it('rejects invalid mono weights through the existing operation', () => {
    const parsed = parseColorStageParams({ ...base, mono: { ...mono, red: -1 } });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.issues[0]?.context.details).toMatchObject({ operation: 'mono' });
  });
});
