import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  type RasterSurface,
} from '../../../src/engines/_shared/raster/surface';
import { applyBackgroundRemoval, applySelection } from '../../../src/engines/prep/selection';

function surface(values: readonly number[], channels = 3): RasterSurface {
  const created = createRasterSurface({
    width: values.length / channels,
    height: 1,
    channels,
    format: 'u8',
    layout: 'chunky',
    data: new Uint8Array(values),
  });
  if (!created.ok) throw new Error('invalid fixture');
  return created.surface;
}

const target = { space: 'rgb' as const, r: 1, g: 0, b: 0 };

describe('colour-range selection and background removal', () => {
  it('selects matching pixels in HSB and rejects non-finite tolerance', () => {
    const input = surface([255, 0, 0, 0, 0, 255]);
    const result = applySelection(input, { space: 'hsb', target, tolerance: 0.1 });

    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(result.mask?.channels).toBe(1);
    expect(Array.from(result.mask?.data as Uint8Array)).toEqual([255, 0]);

    const invalid = applySelection(input, { space: 'hsb', target, tolerance: Number.NaN });
    expect(invalid.status).toBe('rejected');
  });

  it('composes selection, mask and morphology for background removal', () => {
    const input = surface([255, 0, 0, 0, 0, 255]);
    const result = applyBackgroundRemoval(input, {
      selection: { space: 'hsb', target, tolerance: 0.1 },
      cleanup: { operation: 'erode', radiusPx: 0 },
    });

    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(result.surface.channels).toBe(4);
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([255, 0, 0, 255, 0, 0, 255, 0]);
  });

  it('does not mutate the input surface', () => {
    const input = surface([255, 0, 0, 0, 0, 255]);
    const before = Array.from(input.data as Uint8Array);
    applyBackgroundRemoval(input, {
      selection: { space: 'hsb', target, tolerance: 0.1 },
      cleanup: { operation: 'erode', radiusPx: 0 },
    });
    expect(Array.from(input.data as Uint8Array)).toEqual(before);
  });
});
