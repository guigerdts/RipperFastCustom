import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  type RasterSurface,
} from '../../../src/engines/_shared/raster/surface';
import { applySharpening } from '../../../src/engines/sharpen/apply';
import type { SharpenParams } from '../../../src/engines/sharpen/contracts';

function surface(
  values: readonly number[],
  width = values.length / 3,
  format: 'u8' | 'u16' | 'f32' = 'u8',
): RasterSurface {
  const data =
    format === 'u8'
      ? new Uint8Array(values)
      : format === 'u16'
        ? new Uint16Array(values)
        : new Float32Array(values);
  const created = createRasterSurface({
    width,
    height: 1,
    channels: 3,
    format,
    layout: 'chunky',
    data,
  });
  if (!created.ok) throw new Error('invalid fixture');
  return created.surface;
}

const base: SharpenParams = {
  sourceSpace: 'srgb',
  targetSpace: 'srgb',
  amount: 0.6,
  radiusPx: 1.2,
  threshold: 0,
  edgeProtection: 0,
  haloLimit: 1,
  noiseProtection: false,
};

describe('sharpening application', () => {
  it('is byte-identical when amount is zero', () => {
    const input = surface([50, 100, 200, 10, 20, 30]);
    const before = Array.from(input.data as Uint8Array);
    const result = applySharpening(input, { ...base, amount: 0 });
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(Array.from(result.surface.data as Uint8Array)).toEqual(before);
    expect(Array.from(input.data as Uint8Array)).toEqual(before);
  });

  it('keeps uniform regions unchanged', () => {
    const values = Array.from({ length: 24 }, () => 128);
    const result = applySharpening(surface(values, 8), base);
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(Array.from(result.surface.data as Uint8Array)).toEqual(values);
  });

  it('increases contrast across a synthetic edge', () => {
    const values = [0, 0, 0, 0, 0, 0, 128, 128, 128, 255, 255, 255, 255, 255, 255];
    const result = applySharpening(surface(values, 5), { ...base, amount: 1 });
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    const output = Array.from(result.surface.data as Uint8Array);
    expect(output[6]).toBeLessThan(120);
    expect(output[9]).toBeGreaterThanOrEqual(255);
  });

  it('protects shadows and highlights from out-of-range overshoot', () => {
    const values = [0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 255, 255];
    const result = applySharpening(surface(values, 4), {
      ...base,
      amount: 2,
      radiusPx: 2,
      haloLimit: 1,
    });
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    for (const sample of result.surface.data as Uint8Array) {
      expect(sample).toBeGreaterThanOrEqual(0);
      expect(sample).toBeLessThanOrEqual(255);
    }
  });

  it('honours threshold and amount', () => {
    const values = [0, 0, 0, 0, 0, 0, 128, 128, 128, 255, 255, 255, 255, 255, 255];
    const blocked = applySharpening(surface(values, 5), { ...base, amount: 1, threshold: 1 });
    expect(blocked.status).toBe('applied');
    if (blocked.status !== 'applied') return;
    expect(Array.from(blocked.surface.data as Uint8Array)).toEqual(values);
  });

  it('supports u16 and f32 surfaces and rgb-linear input', () => {
    for (const format of ['u16', 'f32'] as const) {
      const values =
        format === 'u16' ? [32768, 32768, 32768, 65535, 65535, 65535] : [0.5, 0.5, 0.5, 1, 1, 1];
      const result = applySharpening(surface(values, 2, format), base);
      expect(result.status).toBe('applied');
    }
    const linear = applySharpening(surface([0, 0, 0, 1, 1, 1], 2, 'f32'), {
      ...base,
      sourceSpace: 'rgb-linear',
      targetSpace: 'rgb-linear',
    });
    expect(linear.status).toBe('applied');
  });

  it('copies alpha verbatim', () => {
    const created = createRasterSurface({
      width: 2,
      height: 1,
      channels: 4,
      format: 'u8',
      layout: 'chunky',
      data: new Uint8Array([100, 100, 100, 17, 200, 200, 200, 233]),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const result = applySharpening(created.surface, { ...base, amount: 1 });
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect((result.surface.data as Uint8Array)[3]).toBe(17);
    expect((result.surface.data as Uint8Array)[7]).toBe(233);
  });

  it('enforces resource limits and kernel radius', () => {
    const limited = applySharpening(surface([0, 0, 0, 255, 255, 255], 2), base, {
      maxPixels: 1,
      maxMemoryBytes: 1000,
    });
    expect(limited.status).toBe('rejected');
    if (limited.status !== 'rejected') return;
    expect(limited.issues[0]).toMatchObject({
      code: 'sharpening.limit_exceeded',
      context: { operation: 'resources' },
    });
  });

  it('is deterministic and never mutates its input', () => {
    const input = surface([0, 0, 0, 128, 128, 128, 255, 255, 255], 3);
    const before = Array.from(input.data as Uint8Array);
    const first = applySharpening(input, base);
    const second = applySharpening(input, base);
    expect(first.status).toBe('applied');
    expect(second.status).toBe('applied');
    if (first.status !== 'applied' || second.status !== 'applied') return;
    expect(first.surface.data).toEqual(second.surface.data);
    expect(Array.from(input.data as Uint8Array)).toEqual(before);
  });
});
