import { describe, expect, it } from 'vitest';
import { convertSurface } from '../../../src/engines/_shared/raster/convert';
import { createRasterSurface, readSample } from '../../../src/engines/_shared/raster/surface';
import type {
  RasterSurface,
  SampleFormat,
  SampleLayout,
} from '../../../src/engines/_shared/raster/surface';

function make(
  format: SampleFormat,
  layout: SampleLayout = 'chunky',
  values: readonly number[] = [],
): RasterSurface {
  const samples =
    values.length > 0 ? values : format === 'u8' ? [255] : format === 'u16' ? [65535] : [1];
  const data =
    format === 'u8'
      ? new Uint8Array(samples)
      : format === 'u16'
        ? new Uint16Array(samples)
        : new Float32Array(samples);
  const result = createRasterSurface({
    width: 1,
    height: 1,
    channels: 1,
    format,
    layout,
    data,
  });
  if (!result.ok) throw new Error(result.issues[0]?.message ?? 'invalid fixture');
  return result.surface;
}

function convert(
  surface: RasterSurface,
  format: SampleFormat,
  layout: SampleLayout,
): RasterSurface {
  const result = convertSurface(surface, { format, layout });
  if (!result.ok) throw new Error(result.issues[0]?.message ?? 'conversion failed');
  return result.surface;
}

describe('centralised raster conversion', () => {
  it('scales u8 to u16 by 65535/255', () => {
    expect(readSample(convert(make('u8'), 'u16', 'chunky'), 0, 0, 0)).toBe(65535);
    expect(readSample(convert(make('u8', 'chunky', [128]), 'u16', 'chunky'), 0, 0, 0)).toBe(32896);
  });

  it('scales u16 to u8 by 255/65535 with the shared quantiser', () => {
    expect(readSample(convert(make('u16'), 'u8', 'chunky'), 0, 0, 0)).toBe(255);
    expect(readSample(convert(make('u16', 'chunky', [32768]), 'u8', 'chunky'), 0, 0, 0)).toBe(128);
  });

  it('maps f32 to and from the integer formats', () => {
    expect(readSample(convert(make('u8'), 'f32', 'chunky'), 0, 0, 0)).toBe(1);
    expect(readSample(convert(make('f32', 'chunky', [0.5]), 'u16', 'chunky'), 0, 0, 0)).toBe(32768);
    expect(readSample(convert(make('f32', 'chunky', [0.5]), 'u8', 'chunky'), 0, 0, 0)).toBe(128);
  });

  it('clamps out-of-range f32 values when targeting an integer format', () => {
    expect(readSample(convert(make('f32', 'chunky', [-3]), 'u8', 'chunky'), 0, 0, 0)).toBe(0);
    expect(readSample(convert(make('f32', 'chunky', [9]), 'u16', 'chunky'), 0, 0, 0)).toBe(65535);
  });

  it('converts chunky to planar and back without changing samples', () => {
    const result = createRasterSurface({
      width: 2,
      height: 2,
      channels: 2,
      format: 'u8',
      layout: 'chunky',
      data: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
    });
    if (!result.ok) throw new Error('invalid fixture');
    const chunky = result.surface;
    const planar = convert(chunky, 'u8', 'planar');

    expect(readSample(planar, 1, 0, 1)).toBe(4);
    expect(readSample(planar, 0, 1, 1)).toBe(6);

    const back = convert(planar, 'u8', 'chunky');
    for (let y = 0; y < 2; y += 1) {
      for (let x = 0; x < 2; x += 1) {
        for (let c = 0; c < 2; c += 1) {
          expect(readSample(back, x, y, c)).toBe(readSample(chunky, x, y, c));
        }
      }
    }
  });

  it('does not mutate the source surface', () => {
    const source = make('u8');
    const before = Array.from(source.data as Uint8Array);
    convert(source, 'u16', 'planar');

    expect(Array.from(source.data as Uint8Array)).toEqual(before);
  });

  it('rejects an unknown target format or layout', () => {
    const source = make('u8');
    const badFormat = convertSurface(source, {
      format: 'u12' as SampleFormat,
      layout: 'chunky',
    });
    const badLayout = convertSurface(source, {
      format: 'u8',
      layout: 'tiled' as SampleLayout,
    });

    expect(badFormat.ok).toBe(false);
    expect(badLayout.ok).toBe(false);
  });
});
