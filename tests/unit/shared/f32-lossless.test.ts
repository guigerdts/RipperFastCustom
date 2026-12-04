import { describe, expect, it } from 'vitest';
import { convertSurface } from '../../../src/engines/_shared/raster/convert';
import { createRasterSurface, readSample } from '../../../src/engines/_shared/raster/surface';
import type { RasterSurface } from '../../../src/engines/_shared/raster/surface';

function f32(layout: 'chunky' | 'planar', values: readonly number[]): RasterSurface {
  const result = createRasterSurface({
    width: 1,
    height: 1,
    channels: values.length,
    format: 'f32',
    layout,
    data: new Float32Array(values),
  });
  if (!result.ok) throw new Error(result.issues[0]?.message ?? 'invalid fixture');
  return result.surface;
}

function resultOf(
  source: RasterSurface,
  format: 'f32' | 'u8' | 'u16',
  layout: 'chunky' | 'planar',
) {
  const result = convertSurface(source, { format, layout });
  if (!result.ok) throw new Error(result.issues[0]?.message ?? 'conversion failed');
  return result.surface;
}

describe('f32 conversion fidelity', () => {
  it('a layout-only f32 conversion preserves out-of-range samples exactly', () => {
    const source = f32('chunky', [-3.5, 0.25, 1.5, 9]);
    const planar = resultOf(source, 'f32', 'planar');

    for (let channel = 0; channel < 4; channel += 1) {
      expect(readSample(planar, 0, 0, channel)).toBe(readSample(source, 0, 0, channel));
    }
  });

  it('f32 to f32 in the same layout is a byte-identical no-op', () => {
    const source = f32('planar', [-1, 2, 3.25]);
    const copy = resultOf(source, 'f32', 'planar');

    expect(Array.from(copy.data as Float32Array)).toEqual(Array.from(source.data as Float32Array));
  });

  it('still clamps when an integer target really requires it', () => {
    const source = f32('chunky', [-3, 9]);

    expect(readSample(resultOf(source, 'u8', 'chunky'), 0, 0, 0)).toBe(0);
    expect(readSample(resultOf(source, 'u8', 'chunky'), 0, 0, 1)).toBe(255);
    expect(readSample(resultOf(source, 'u16', 'chunky'), 0, 0, 0)).toBe(0);
    expect(readSample(resultOf(source, 'u16', 'chunky'), 0, 0, 1)).toBe(65535);
  });
});
