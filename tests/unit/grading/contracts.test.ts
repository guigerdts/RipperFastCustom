import { describe, expect, it } from 'vitest';
import { parseGradingParams } from '../../../src/engines/grading/contracts';

const base = {
  sourceSpace: 'srgb' as const,
  targetSpace: 'srgb' as const,
  tone: null,
  curves: null,
  gradient: null,
};

const identityStops = [
  { position: 0, color: { space: 'rgb' as const, r: 0, g: 0, b: 0 } },
  { position: 1, color: { space: 'rgb' as const, r: 1, g: 1, b: 1 } },
];

describe('grading contracts', () => {
  it('accepts an identity configuration', () => {
    const parsed = parseGradingParams(base);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value).toEqual(base);
  });

  it('normalises a valid gradient exactly once', () => {
    const parsed = parseGradingParams({
      ...base,
      gradient: { stops: identityStops, interpolation: 'srgb', resolution: 256 },
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.gradient?.stops.map((stop) => stop.position)).toEqual([0, 1]);
    expect(parsed.value.gradient?.interpolation).toBe('srgb');
  });

  it('rejects invalid tone, curve and gradient settings with operation context', () => {
    const cases = [
      { ...base, tone: { lift: -0.1, gamma: 1, gain: 1 } },
      { ...base, tone: { lift: 0, gamma: 0, gain: 1 } },
      {
        ...base,
        curves: [
          { x: 0, y: 0 },
          { x: 0.5, y: 1 },
          { x: 1, y: 0.5 },
        ],
      },
      { ...base, gradient: { stops: identityStops, interpolation: 'xyz', resolution: 256 } },
      { ...base, gradient: { stops: identityStops, interpolation: 'srgb', resolution: 1 } },
    ];
    for (const value of cases) {
      const parsed = parseGradingParams(value);
      expect(parsed.ok).toBe(false);
      if (parsed.ok) continue;
      expect(parsed.issues[0]?.context.operation).toBeDefined();
      expect(parsed.issues[0]?.severity).toBe('error');
    }
  });

  it('rejects out-of-range stop colours instead of clipping them', () => {
    const parsed = parseGradingParams({
      ...base,
      gradient: {
        stops: [
          { position: 0, color: { space: 'rgb', r: 1.2, g: 0, b: 0 } },
          { position: 1, color: { space: 'rgb', r: 1, g: 1, b: 1 } },
        ],
        interpolation: 'srgb',
        resolution: 256,
      },
    });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.issues[0]).toMatchObject({
      code: 'grading.stop_invalid',
      context: { operation: 'gradient' },
    });
  });
});
