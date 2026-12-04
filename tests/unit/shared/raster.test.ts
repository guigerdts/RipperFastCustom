import { describe, expect, it } from 'vitest';
import {
  asCoverageSurface,
  createRasterSurface,
  readNormalized,
  readSample,
  writeNormalized,
  MAX_SURFACE_DIMENSION,
  MAX_SURFACE_PIXELS,
} from '../../../src/engines/_shared/raster/surface';

function u8(overrides: Record<string, unknown> = {}) {
  return {
    width: 2,
    height: 2,
    channels: 2,
    format: 'u8',
    layout: 'chunky',
    data: new Uint8Array(8),
    ...overrides,
  };
}

function codes(result: ReturnType<typeof createRasterSurface>): string[] {
  return result.ok ? [] : result.issues.map((issue) => issue.code);
}

describe('canonical raster surface', () => {
  it('accepts a valid u8 chunky surface', () => {
    const result = createRasterSurface(u8());

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.surface.data).toHaveLength(8);
  });

  it.each([
    ['zero width', { width: 0 }, 'surface.dimension'],
    ['negative height', { height: -1 }, 'surface.dimension'],
    ['fractional width', { width: 1.5 }, 'surface.dimension'],
    ['oversized dimension', { width: MAX_SURFACE_DIMENSION + 1 }, 'surface.dimension'],
    ['oversized area', { width: 10000, height: 10000 }, 'surface.area'],
    ['zero channels', { channels: 0 }, 'surface.channels'],
    ['unknown format', { format: 'u4' }, 'surface.format'],
    ['unknown layout', { layout: 'interleaved' }, 'surface.layout'],
    ['too short', { data: new Uint8Array(7) }, 'surface.length'],
    ['too long', { data: new Uint8Array(9) }, 'surface.length'],
  ])('rejects %s', (_label, overrides, expected) => {
    expect(codes(createRasterSurface(u8(overrides)))).toContain(expected);
  });

  it('rejects a typed array that disagrees with the declared format', () => {
    expect(codes(createRasterSurface(u8({ format: 'u16' })))).toContain('surface.format');
    expect(codes(createRasterSurface(u8({ format: 'f32', data: new Float32Array(8) })))).toEqual(
      [],
    );
  });

  it('reports the declared area limit used by the frozen graphics contract', () => {
    expect(MAX_SURFACE_DIMENSION).toBe(16384);
    expect(MAX_SURFACE_PIXELS).toBe(33_554_432);
  });

  it('reads chunky samples at (x * channels + c) offsets', () => {
    const surface = createRasterSurface(u8({ data: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) }));
    expect(surface.ok).toBe(true);
    if (!surface.ok) return;

    expect(readSample(surface.surface, 1, 0, 1)).toBe(4);
    expect(readSample(surface.surface, 0, 1, 1)).toBe(6);
  });

  it('reads planar samples at channel-major offsets', () => {
    const surface = createRasterSurface(
      u8({ layout: 'planar', data: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) }),
    );
    expect(surface.ok).toBe(true);
    if (!surface.ok) return;

    expect(readSample(surface.surface, 1, 0, 1)).toBe(6);
    expect(readSample(surface.surface, 0, 1, 1)).toBe(7);
  });

  it('normalises u8, u16 and f32 to [0, 1] using each format scale', () => {
    const u8Surface = createRasterSurface(u8({ data: new Uint8Array([255, 0, 0, 0, 0, 0, 0, 0]) }));
    const u16Surface = createRasterSurface(
      u8({ format: 'u16', data: new Uint16Array([65535, 0, 0, 0, 0, 0, 0, 0]) }),
    );
    const f32Surface = createRasterSurface(
      u8({ format: 'f32', data: new Float32Array([0.25, 0, 0, 0, 0, 0, 0, 0]) }),
    );
    expect(u8Surface.ok && u16Surface.ok && f32Surface.ok).toBe(true);
    if (!u8Surface.ok || !u16Surface.ok || !f32Surface.ok) return;

    expect(readNormalized(u8Surface.surface, 0, 0, 0)).toBe(1);
    expect(readNormalized(u16Surface.surface, 0, 0, 0)).toBe(1);
    expect(readNormalized(f32Surface.surface, 0, 0, 0)).toBe(0.25);
  });

  it('writes normalised values with explicit per-format quantisation', () => {
    const u8Result = createRasterSurface(u8());
    const u16Result = createRasterSurface(u8({ format: 'u16', data: new Uint16Array(8) }));
    const f32Result = createRasterSurface(u8({ format: 'f32', data: new Float32Array(8) }));

    for (const result of [u8Result, u16Result, f32Result]) {
      if (!result.ok) throw new Error('invalid fixture');
      writeNormalized(result.surface, 0, 0, 0, 0.5);
    }
    if (!u8Result.ok || !u16Result.ok || !f32Result.ok) throw new Error('invalid fixture');
    expect(readSample(u8Result.surface, 0, 0, 0)).toBe(128);
    expect(readSample(u16Result.surface, 0, 0, 0)).toBe(32768);
    expect(readSample(f32Result.surface, 0, 0, 0)).toBe(0.5);
  });

  it('bridges to the frozen graphics coverage shape without editing it', () => {
    const singleChannel = createRasterSurface(u8({ channels: 1, data: new Uint8Array(4) }));
    const multiChannel = createRasterSurface(u8());
    expect(singleChannel.ok && multiChannel.ok).toBe(true);
    if (!singleChannel.ok || !multiChannel.ok) return;

    expect(asCoverageSurface(singleChannel.surface)).toEqual({
      width: 2,
      height: 2,
      data: singleChannel.surface.data,
    });
    expect(asCoverageSurface(multiChannel.surface)).toBeNull();
  });
});
