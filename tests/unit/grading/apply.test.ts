import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  type RasterSurface,
} from '../../../src/engines/_shared/raster/surface';
import { applyGrading } from '../../../src/engines/grading/apply';
import type { GradingParams } from '../../../src/engines/grading/contracts';

function surface(values: readonly number[], format: 'u8' | 'u16' | 'f32' = 'u8'): RasterSurface {
  const data =
    format === 'u8'
      ? new Uint8Array(values)
      : format === 'u16'
        ? new Uint16Array(values)
        : new Float32Array(values);
  const created = createRasterSurface({
    width: values.length / 3,
    height: 1,
    channels: 3,
    format,
    layout: 'chunky',
    data,
  });
  if (!created.ok) throw new Error('invalid fixture');
  return created.surface;
}

const base: GradingParams = {
  sourceSpace: 'srgb',
  targetSpace: 'srgb',
  tone: null,
  curves: null,
  gradient: null,
};

describe('grading application', () => {
  it('is byte-identical for an empty configuration', () => {
    const result = applyGrading(surface([100, 150, 200]), base);
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([100, 150, 200]);
  });

  it('applies gamma tone to a neutral surface', () => {
    const result = applyGrading(surface([128, 128, 128]), {
      ...base,
      tone: { lift: 0, gamma: 2, gain: 1 },
    });
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([64, 64, 64]);
  });

  it('maps luminance through an identity gradient LUT', () => {
    const stops = [
      { position: 0, color: { space: 'rgb' as const, r: 0, g: 0, b: 0 } },
      { position: 1, color: { space: 'rgb' as const, r: 1, g: 1, b: 1 } },
    ];
    const config = {
      ...base,
      gradient: { stops, interpolation: 'srgb' as const, resolution: 256 },
    };

    for (const [input, expected] of [
      [0, 0],
      [128, 128],
      [255, 255],
    ] as const) {
      const result = applyGrading(surface([input, input, input]), config);
      expect(result.status).toBe('applied');
      if (result.status !== 'applied') return;
      expect(Array.from(result.surface.data as Uint8Array)).toEqual([expected, expected, expected]);
    }
  });

  it('supports u16 and f32 surfaces', () => {
    for (const format of ['u16', 'f32'] as const) {
      const values = format === 'u16' ? [32768, 32768, 32768] : [0.5, 0.5, 0.5];
      const result = applyGrading(surface(values, format), {
        ...base,
        tone: { lift: 0, gamma: 2, gain: 1 },
      });
      expect(result.status).toBe('applied');
    }
  });

  it('rejects an unsupported resource estimate', () => {
    const result = applyGrading(surface([128, 128, 128]), base, {
      maxPixels: 0,
      maxMemoryBytes: 0,
    });
    expect(result.status).toBe('rejected');
  });

  it('rejects an out-of-gamut gradient stop with operation context', () => {
    const result = applyGrading(surface([128, 128, 128]), {
      ...base,
      gradient: {
        stops: [
          { position: 0, color: { space: 'rgb', r: 1.5, g: 0, b: 0 } },
          { position: 1, color: { space: 'rgb', r: 1, g: 1, b: 1 } },
        ],
        interpolation: 'srgb',
        resolution: 256,
      },
    });
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(result.issues[0]).toMatchObject({
      code: 'grading.stop_invalid',
      context: { operation: 'gradient' },
    });
  });

  it('applies operations in the fixed order tone -> curves -> gradient', () => {
    const result = applyGrading(surface([100, 100, 100]), {
      ...base,
      curves: [
        { x: 0, y: 0 },
        { x: 0.5, y: 0 },
        { x: 1, y: 1 },
      ],
      gradient: {
        stops: identityStops(),
        interpolation: 'linear-rgb',
        resolution: 256,
      },
    });
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    // Curves zero the value before the gradient samples it; reversing the
    // order would sample the gradient at ~0.39 and then curve to ~80.
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([0, 0, 0]);
  });

  it('handles large surfaces within declared limits', () => {
    const width = 512;
    const height = 512;
    const data = new Uint8Array(width * height * 3).fill(128);
    const created = createRasterSurface({
      width,
      height,
      channels: 3,
      format: 'u8',
      layout: 'chunky',
      data,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const accepted = applyGrading(
      created.surface,
      {
        ...base,
        tone: { lift: 0, gamma: 2, gain: 1 },
      },
      { maxPixels: width * height, maxMemoryBytes: data.length },
    );
    expect(accepted.status).toBe('applied');
    if (accepted.status !== 'applied') return;
    expect(accepted.surface.data.length).toBe(data.length);
    expect(accepted.surface.data[0]).toBe(64);

    const rejected = applyGrading(created.surface, base, {
      maxPixels: width * height - 1,
      maxMemoryBytes: data.length,
    });
    expect(rejected.status).toBe('rejected');
    if (rejected.status !== 'rejected') return;
    expect(rejected.issues[0]).toMatchObject({ code: 'grading.limit_exceeded' });
  });

  it('preserves extended f32 values produced by gain', () => {
    const result = applyGrading(surface([0.5, 0.5, 0.5], 'f32'), {
      ...base,
      tone: { lift: 0, gamma: 1, gain: 3 },
    });
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(Array.from(result.surface.data as Float32Array)[0]).toBeCloseTo(1.5, 6);
  });

  it('does not mutate the input surface', () => {
    const input = surface([100, 150, 200]);
    const before = Array.from(input.data as Uint8Array);
    applyGrading(input, { ...base, tone: { lift: 0, gamma: 2, gain: 1 } });
    expect(Array.from(input.data as Uint8Array)).toEqual(before);
  });
});

function identityStops() {
  return [
    { position: 0, color: { space: 'rgb' as const, r: 0, g: 0, b: 0 } },
    { position: 1, color: { space: 'rgb' as const, r: 1, g: 1, b: 1 } },
  ];
}
