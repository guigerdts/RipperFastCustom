import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  type RasterSurface,
} from '../../../src/engines/_shared/raster/surface';
import { cleanupAlpha } from '../../../src/engines/prep/alpha';

function surface(values: readonly number[]): RasterSurface {
  const created = createRasterSurface({
    width: 1,
    height: 1,
    channels: 4,
    format: 'u8',
    layout: 'chunky',
    data: new Uint8Array(values),
  });
  if (!created.ok) throw new Error('invalid fixture');
  return created.surface;
}

describe('alpha cleanup', () => {
  it('thresholds alpha below the declared minimum', () => {
    const result = cleanupAlpha(surface([255, 0, 0, 10]), { threshold: 0.2, defringeRadiusPx: 0 });

    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([255, 0, 0, 0]);
  });

  it('keeps alpha above the threshold', () => {
    const result = cleanupAlpha(surface([255, 0, 0, 200]), { threshold: 0.2, defringeRadiusPx: 0 });
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect((result.surface.data as Uint8Array)[3]).toBe(200);
  });

  it('rejects a missing alpha channel', () => {
    const created = createRasterSurface({
      width: 1,
      height: 1,
      channels: 3,
      format: 'u8',
      layout: 'chunky',
      data: new Uint8Array([255, 0, 0]),
    });
    if (!created.ok) throw new Error('invalid fixture');
    const result = cleanupAlpha(created.surface, { threshold: 0.2, defringeRadiusPx: 0 });
    expect(result.status).toBe('rejected');
  });
});
