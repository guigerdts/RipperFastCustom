import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  type RasterSurface,
} from '../../../../src/engines/_shared/raster/surface';
import { applyColorStage } from '../../../../src/engines/color/stages/apply';
import type { ColorStageParams } from '../../../../src/engines/color/stages/contracts';

function surface(values: readonly number[], format: 'u8' | 'f32' = 'u8'): RasterSurface {
  const data = format === 'u8' ? new Uint8Array(values) : new Float32Array(values);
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

const base: ColorStageParams = {
  sourceSpace: 'srgb',
  targetSpace: 'srgb',
  conversion: null,
  mono: null,
  balance: null,
  gamut: { mode: 'reject' },
};

const equalMono = {
  red: 1,
  yellow: 1,
  green: 1,
  cyan: 1,
  blue: 1,
  magenta: 1,
  constant: 0,
};

describe('color stage application', () => {
  it('is byte-identical for identity configuration', () => {
    const result = applyColorStage(surface([100, 150, 200]), base);
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([100, 150, 200]);
  });

  it('round-trips RGB -> Lab -> RGB', () => {
    const result = applyColorStage(surface([255, 0, 0]), {
      ...base,
      conversion: { target: 'lab' },
    });
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([255, 0, 0]);
  });

  it('applies monochrome after preparation', () => {
    const result = applyColorStage(surface([100, 150, 200]), { ...base, mono: equalMono });
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([150, 150, 150]);
  });

  it('rejects an out-of-gamut result with reject policy', () => {
    const result = applyColorStage(surface([100, 150, 200]), {
      ...base,
      mono: { ...equalMono, constant: 1 },
    });
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(result.issues[0]?.context.details).toMatchObject({ operation: 'mono' });
  });

  it('clamps an extended device result with acknowledged clip', () => {
    const result = applyColorStage(surface([100, 150, 200]), {
      ...base,
      mono: { ...equalMono, constant: 1 },
      gamut: { mode: 'clip', acknowledged: true },
    });
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([255, 255, 255]);
  });

  it('preserves extended device values in f32 with preserve-f32', () => {
    const result = applyColorStage(surface([100 / 255, 150 / 255, 200 / 255], 'f32'), {
      ...base,
      mono: { ...equalMono, constant: 1 },
      gamut: { mode: 'preserve-f32' },
    });
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(Array.from(result.surface.data as Float32Array)[0]).toBeCloseTo(1.5882353, 6);
  });

  it('does not mutate the input surface', () => {
    const input = surface([100, 150, 200]);
    const before = Array.from(input.data as Uint8Array);
    applyColorStage(input, { ...base, mono: equalMono });
    expect(Array.from(input.data as Uint8Array)).toEqual(before);
  });
});
