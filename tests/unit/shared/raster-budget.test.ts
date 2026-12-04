import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  MAX_SURFACE_BYTES,
  MAX_SURFACE_CHANNELS,
  MAX_SURFACE_PIXELS,
  requiredSurfaceBytes,
} from '../../../src/engines/_shared/raster/surface';
import type { SampleFormat } from '../../../src/engines/_shared/raster/surface';

function codes(result: ReturnType<typeof createRasterSurface>): string[] {
  return result.ok ? [] : result.issues.map((issue) => issue.code);
}

describe('raster memory budget', () => {
  it('keeps the existing pixel limit unchanged', () => {
    expect(MAX_SURFACE_PIXELS).toBe(33_554_432);
    expect(
      codes(
        createRasterSurface({
          width: 10000,
          height: 10000,
          channels: 1,
          format: 'u8',
          layout: 'chunky',
          data: new Uint8Array(0),
        }),
      ),
    ).toContain('surface.area');
  });

  it.each([
    ['u8', 2, 3, 1, 6],
    ['u8', 4, 1, 1, 4],
    ['u16', 2, 3, 2, 24],
    ['u16', 4, 8, 4, 256],
    ['f32', 2, 3, 2, 48],
    ['f32', 4, 8, 4, 512],
  ] as const)(
    'computes safe bytes for %s %ix%i channels=%i',
    (format, w, h, channels, expected) => {
      expect(requiredSurfaceBytes(w, h, channels, format)).toBe(expected);
      expect(Number.isSafeInteger(requiredSurfaceBytes(w, h, channels, format))).toBe(true);
    },
  );

  it('declares an explicit channel cap and byte budget', () => {
    expect(MAX_SURFACE_CHANNELS).toBe(8);
    expect(MAX_SURFACE_BYTES).toBe(268_435_456);
  });

  it('rejects more channels than the declared cap', () => {
    const result = createRasterSurface({
      width: 2,
      height: 2,
      channels: MAX_SURFACE_CHANNELS + 1,
      format: 'u8',
      layout: 'chunky',
      data: new Uint8Array(0),
    });

    expect(codes(result)).toContain('surface.channels');
  });

  it.each([['f32', 4] as const, ['f32', 8] as const, ['u16', 8] as const])(
    'rejects %s with %i channels at the pixel limit before allocating',
    (format, channels) => {
      const result = createRasterSurface({
        width: 16384,
        height: 2048,
        channels,
        format,
        layout: 'chunky',
        data: new Uint8Array(0),
      });

      expect(codes(result)).toContain('surface.memory');
    },
  );

  it('accepts a request exactly at the byte budget', () => {
    expect(requiredSurfaceBytes(16384, 2048, 4, 'u16')).toBe(MAX_SURFACE_BYTES);
    expect(requiredSurfaceBytes(16384, 2048, 8, 'u8')).toBe(MAX_SURFACE_BYTES);
  });

  it('rejects unsafe arithmetic instead of producing an imprecise size', () => {
    expect(() => requiredSurfaceBytes(16384, 2048, Number.MAX_SAFE_INTEGER, 'u8')).toThrow(/safe/);
  });

  it('rejects an unknown format before computing bytes', () => {
    expect(() => requiredSurfaceBytes(2, 2, 1, 'u12' as SampleFormat)).toThrow(/format/);
  });
});
