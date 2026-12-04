import { describe, expect, it } from 'vitest';
import { buildGradientLut, normaliseGradient } from '../../../src/engines/grading/gradient';

const black = { space: 'rgb' as const, r: 0, g: 0, b: 0 };
const white = { space: 'rgb' as const, r: 1, g: 1, b: 1 };

describe('gradient definition and LUT', () => {
  it('normalises stops deterministically: sort, dedupe and insert endpoints', () => {
    const normalised = normaliseGradient({
      stops: [
        { position: 1, color: white },
        { position: 0.5, color: { space: 'rgb', r: 0.5, g: 0.5, b: 0.5 } },
        { position: 0.5, color: black },
      ],
      interpolation: 'srgb',
    });

    expect(normalised.map((stop) => stop.position)).toEqual([0, 0.5, 1]);
    expect(normalised[0]?.color).toEqual(black);
    expect(normalised[2]?.color).toEqual(white);
  });

  it('rejects non-finite positions and colours', () => {
    expect(() =>
      normaliseGradient({
        stops: [
          { position: Number.NaN, color: black },
          { position: 1, color: white },
        ],
        interpolation: 'srgb',
      }),
    ).toThrow(/finite/);
  });

  it('builds a linear ramp in sRGB interpolation', () => {
    const lut = buildGradientLut(
      {
        stops: [
          { position: 0, color: black },
          { position: 1, color: white },
        ],
        interpolation: 'srgb',
      },
      3,
    );

    expect(Array.from(lut)).toEqual([0, 0, 0, 0.5, 0.5, 0.5, 1, 1, 1]);
  });

  it('builds a brighter midpoint in linear-rgb interpolation', () => {
    const lut = buildGradientLut(
      {
        stops: [
          { position: 0, color: black },
          { position: 1, color: white },
        ],
        interpolation: 'linear-rgb',
      },
      3,
    );

    expect(lut[3]).toBeGreaterThan(0.5);
    expect(lut[3]).toBeCloseTo(0.735358, 5);
  });

  it('keeps Lab interpolation endpoints valid', () => {
    const lut = buildGradientLut(
      {
        stops: [
          { position: 0, color: black },
          { position: 1, color: white },
        ],
        interpolation: 'lab',
      },
      3,
    );

    expect(lut[0]).toBeCloseTo(0, 3);
    expect(lut[6]).toBeGreaterThan(0.99);
    expect(lut[3]).toBeGreaterThan(0);
    expect(lut[3]).toBeLessThan(1);
  });
});
