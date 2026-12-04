import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  type RasterSurface,
  type SampleFormat,
  type SampleLayout,
} from '../../../../src/engines/_shared/raster/surface';
import { convertSurface } from '../../../../src/engines/_shared/raster/convert';
import { srgbEncode } from '../../../../src/engines/color/spaces/srgb';
import {
  materializeColorToSurface,
  readColorFromSurface,
  type SurfaceColorSpace,
} from '../../../../src/engines/color/adapters/surface';

const makeSurface = (
  format: SampleFormat,
  layout: SampleLayout,
  values: readonly number[],
  channels = 3,
): RasterSurface => {
  const data =
    format === 'u8'
      ? new Uint8Array(values)
      : format === 'u16'
        ? new Uint16Array(values)
        : new Float32Array(values);
  const result = createRasterSurface({ width: 1, height: 1, channels, format, layout, data });
  if (!result.ok) throw new Error(result.issues[0]?.message ?? 'invalid fixture');
  return result.surface;
};

const target = (overrides: Record<string, unknown> = {}) => ({
  width: 1,
  height: 1,
  channels: 3,
  format: 'u8' as SampleFormat,
  layout: 'chunky' as SampleLayout,
  space: 'srgb' as SurfaceColorSpace,
  ...overrides,
});

const linear = (r: number, g: number, b: number) => ({
  space: 'rgb-linear-extended' as const,
  r,
  g,
  b,
  overflow: [] as ('r' | 'g' | 'b')[],
  gamut: 'out' as const,
});
const device = (r: number, g: number, b: number) => ({
  space: 'rgb-extended' as const,
  r,
  g,
  b,
  overflow: [] as ('r' | 'g' | 'b')[],
  gamut: 'out' as const,
});
const rgb = (r: number, g: number, b: number) => ({ space: 'rgb' as const, r, g, b });
const codes = (issues: readonly { code: string }[]) => issues.map((issue) => issue.code);

describe('readColorFromSurface', () => {
  it('reads normalized samples through the shared API for chunky u8', () => {
    const result = readColorFromSurface(makeSurface('u8', 'chunky', [255, 0, 128]), 'srgb');
    expect(result.status).toBe('read');
    if (result.status !== 'read') return;
    expect(result.color).toEqual(rgb(1, 0, 128 / 255));
  });

  it('honours planar layout when reading another pixel', () => {
    const chunky = createRasterSurface({
      width: 2,
      height: 1,
      channels: 3,
      format: 'u8',
      layout: 'chunky',
      data: new Uint8Array([255, 0, 0, 0, 255, 0]),
    });
    if (!chunky.ok) throw new Error('invalid fixture');
    const converted = convertSurface(chunky.surface, { format: 'u8', layout: 'planar' });
    if (!converted.ok) throw new Error('conversion failed');

    const result = readColorFromSurface(converted.surface, 'srgb', 1, 0);
    expect(result.status).toBe('read');
    if (result.status !== 'read') return;
    expect(result.color).toEqual(rgb(0, 1, 0));
  });

  it('encodes a declared linear source into sRGB RgbColor', () => {
    const result = readColorFromSurface(
      makeSurface('f32', 'chunky', [0.5, 0.5, 0.5]),
      'rgb-linear',
    );
    expect(result.status).toBe('read');
    if (result.status !== 'read') return;
    expect(result.color.r).toBeCloseTo(srgbEncode(0.5), 12);
  });

  it('rejects non-finite surface samples', () => {
    const result = readColorFromSurface(
      makeSurface('f32', 'chunky', [Number.NaN, 0, 0]),
      'rgb-linear',
    );
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(codes(result.issues)).toContain('color.non_finite_channel');
  });

  it('rejects an invalid surface using the shared validation', () => {
    const result = readColorFromSurface({ width: 0, height: 1 }, 'srgb');
    expect(result.status).toBe('rejected');
  });

  it('does not mutate the input surface', () => {
    const surface = makeSurface('u16', 'planar', [65535, 32768, 0]);
    const before = Array.from(surface.data as Uint16Array);
    readColorFromSurface(surface, 'srgb');
    expect(Array.from(surface.data as Uint16Array)).toEqual(before);
  });
});

describe('materializeColorToSurface', () => {
  it('writes an in-gamut RgbColor to u8 chunky sRGB', () => {
    const result = materializeColorToSurface(rgb(1, 0, 0.5), target(), { mode: 'reject' });
    expect(result.status).toBe('materialized');
    if (result.status !== 'materialized') return;
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([255, 0, 128]);
    expect(result.targetSpace).toBe('srgb');
    expect(result.policy).toEqual({ mode: 'reject' });
  });

  it.each([
    ['u8', 'chunky'],
    ['u16', 'planar'],
    ['f32', 'chunky'],
  ] as const)('materializes into %s %s surfaces', (format, layout) => {
    const result = materializeColorToSurface(rgb(0.25, 0.5, 0.75), target({ format, layout }), {
      mode: 'reject',
    });
    expect(result.status).toBe('materialized');
    if (result.status !== 'materialized') return;
    expect(result.surface.format).toBe(format);
    expect(result.surface.layout).toBe(layout);
    expect(result.surface.channels).toBe(3);
  });

  it('rejects an extended linear RGB with the reject policy without a surface', () => {
    const result = materializeColorToSurface(linear(-0.5, 1.5, 0.25), target(), { mode: 'reject' });
    expect(result.status).toBe('rejected');
    expect(result).not.toHaveProperty('surface');
  });

  it('clamps linear components in the linear domain before sRGB encoding', () => {
    const result = materializeColorToSurface(linear(-0.5, 1.5, 0.5), target(), {
      mode: 'clip',
      acknowledged: true,
    });
    expect(result.status).toBe('materialized');
    if (result.status !== 'materialized') return;
    const expectedMiddle = Math.floor(srgbEncode(0.5) * 255 + 0.5);
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([0, 255, expectedMiddle]);
  });

  it('clamps linear components without encoding for a linear destination', () => {
    const result = materializeColorToSurface(
      linear(-0.5, 1.5, 0.25),
      target({ format: 'f32', space: 'rgb-linear' }),
      { mode: 'clip', acknowledged: true },
    );
    expect(result.status).toBe('materialized');
    if (result.status !== 'materialized') return;
    expect(Array.from(result.surface.data as Float32Array)).toEqual([0, 1, 0.25]);
    expect(result.targetSpace).toBe('rgb-linear');
  });

  it('preserves out-of-range linear values only in f32 linear destinations', () => {
    const preserved = materializeColorToSurface(
      linear(-0.5, 1.5, 0.25),
      target({ format: 'f32', space: 'rgb-linear' }),
      { mode: 'preserve-f32' },
    );
    expect(preserved.status).toBe('materialized');
    if (preserved.status !== 'materialized') return;
    expect(Array.from(preserved.surface.data as Float32Array)).toEqual([-0.5, 1.5, 0.25]);

    const srgb = materializeColorToSurface(
      linear(-0.5, 1.5, 0.25),
      target({ format: 'f32', space: 'srgb' }),
      { mode: 'preserve-f32' },
    );
    const nonF32 = materializeColorToSurface(linear(-0.5, 1.5, 0.25), target(), {
      mode: 'preserve-f32',
    });
    expect(srgb.status).toBe('rejected');
    expect(nonF32.status).toBe('rejected');
  });

  it('clamps encoded device components in the device domain', () => {
    const result = materializeColorToSurface(device(-0.5, 1.5, 0.25), target(), {
      mode: 'clip',
      acknowledged: true,
    });
    expect(result.status).toBe('materialized');
    if (result.status !== 'materialized') return;
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([0, 255, 64]);
  });

  it('preserves out-of-range encoded device values in f32 with a declared destination', () => {
    const result = materializeColorToSurface(device(-0.5, 1.5, 0.25), target({ format: 'f32' }), {
      mode: 'preserve-f32',
    });
    expect(result.status).toBe('materialized');
    if (result.status !== 'materialized') return;
    expect(Array.from(result.surface.data as Float32Array)).toEqual([-0.5, 1.5, 0.25]);
    expect(result.targetSpace).toBe('srgb');

    const linearTarget = materializeColorToSurface(
      device(-0.5, 1.5, 0.25),
      target({ format: 'f32', space: 'rgb-linear' }),
      { mode: 'preserve-f32' },
    );
    expect(linearTarget.status).toBe('rejected');
  });

  it('rejects clip without an explicit acknowledgment', () => {
    for (const policy of [{ mode: 'clip' }, { mode: 'clip', acknowledged: false }]) {
      const result = materializeColorToSurface(linear(1.5, 0, 0), target(), policy);
      expect(result.status).toBe('rejected');
      if (result.status !== 'rejected') return;
      expect(codes(result.issues)).toContain('color.gamut_policy_required');
    }
  });

  it('rejects a missing policy and unknown destination representation', () => {
    expect(materializeColorToSurface(rgb(0, 0, 0), target(), undefined).status).toBe('rejected');
    expect(
      materializeColorToSurface(rgb(0, 0, 0), target({ space: 'cmyk' }), { mode: 'reject' }).status,
    ).toBe('rejected');
  });

  it('rejects invalid targets and memory-budget violations through shared validation', () => {
    const invalid = materializeColorToSurface(rgb(0, 0, 0), target({ channels: 2 }), {
      mode: 'reject',
    });
    const huge = materializeColorToSurface(
      rgb(0, 0, 0),
      target({ width: 16384, height: 2048, channels: 4, format: 'f32' }),
      { mode: 'reject' },
    );
    expect(invalid.status).toBe('rejected');
    expect(huge.status).toBe('rejected');
    if (huge.status !== 'rejected') return;
    expect(codes(huge.issues)).toContain('surface.memory');
  });

  it('rejects non-finite extended components', () => {
    const result = materializeColorToSurface(linear(Number.NaN, 0, 0), target(), {
      mode: 'reject',
    });
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(codes(result.issues)).toContain('color.non_finite_channel');
  });

  it('writes alpha as neutral when the target has four channels', () => {
    const result = materializeColorToSurface(rgb(1, 0, 0), target({ channels: 4 }), {
      mode: 'reject',
    });
    expect(result.status).toBe('materialized');
    if (result.status !== 'materialized') return;
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([255, 0, 0, 255]);
  });

  it('never indexes the buffer directly in the adapter source', () => {
    const source = readFileSync(
      path.resolve(process.cwd(), 'src/engines/color/adapters/surface.ts'),
      'utf8',
    );
    expect(source).not.toMatch(/\.data\s*\[/);
  });
});
