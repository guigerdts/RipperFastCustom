import { describe, expect, it } from 'vitest';
import type { ExtendedLinearRgb, ExtendedRgbColor } from '../../../../src/engines/color';

const linear: ExtendedLinearRgb = {
  space: 'rgb-linear-extended',
  r: -0.2,
  g: 1.4,
  b: 0.5,
  overflow: ['r', 'g'],
  gamut: 'out',
};
const device: ExtendedRgbColor = {
  space: 'rgb-extended',
  r: -0.5,
  g: 4,
  b: 0.5,
  overflow: ['r', 'g'],
  gamut: 'out',
};

describe('extended RGB carriers', () => {
  it('declares two distinct space discriminators', () => {
    expect(linear.space).toBe('rgb-linear-extended');
    expect(device.space).toBe('rgb-extended');
  });

  it('rejects assigning a device carrier where a linear carrier is required', () => {
    // @ts-expect-error device RGB is not linear extended RGB
    const wrong: ExtendedLinearRgb = device;
    expect(wrong).toBe(device);
  });

  it('rejects assigning a linear carrier where a device carrier is required', () => {
    // @ts-expect-error linear extended RGB is not device RGB
    const wrong: ExtendedRgbColor = linear;
    expect(wrong).toBe(linear);
  });
});
