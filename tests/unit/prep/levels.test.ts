import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  type RasterSurface,
} from '../../../src/engines/_shared/raster/surface';
import { applyLevels } from '../../../src/engines/prep/levels';

function surface(values: readonly number[]): RasterSurface {
  const created = createRasterSurface({
    width: values.length / 3,
    height: 1,
    channels: 3,
    format: 'u8',
    layout: 'chunky',
    data: new Uint8Array(values),
  });
  if (!created.ok) throw new Error('invalid fixture');
  return created.surface;
}

const identity = {
  inputBlack: 0,
  inputWhite: 1,
  gamma: 1,
  outputBlack: 0,
  outputWhite: 1,
};

describe('image preparation levels', () => {
  it('is exact for identity parameters', () => {
    const input = surface([64, 128, 192]);
    const result = applyLevels(input, identity);

    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([64, 128, 192]);
  });

  it('applies gamma as x^(1/gamma) per channel', () => {
    const result = applyLevels(surface([64, 128, 192]), { ...identity, gamma: 2 });

    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([128, 181, 221]);
  });

  it('remaps output levels', () => {
    const result = applyLevels(surface([0, 128, 255]), {
      ...identity,
      outputBlack: 0.25,
      outputWhite: 0.75,
    });

    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([64, 128, 191]);
  });

  it('rejects an invalid black/white point ordering', () => {
    const result = applyLevels(surface([64, 128, 192]), {
      ...identity,
      inputBlack: 0.8,
      inputWhite: 0.2,
    });
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(result.issues[0]?.context.operation).toBe('levels');
  });

  it('does not mutate the input surface', () => {
    const input = surface([64, 128, 192]);
    const before = Array.from(input.data as Uint8Array);
    applyLevels(input, { ...identity, gamma: 2 });
    expect(Array.from(input.data as Uint8Array)).toEqual(before);
  });
});
