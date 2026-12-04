import { describe, expect, it } from 'vitest';
import { convertSurface } from '../../../src/engines/_shared/raster/convert';
import { quantiseU16 } from '../../../src/engines/_shared/numeric/guards';
import { createRasterSurface, readSample } from '../../../src/engines/_shared/raster/surface';
import type { RasterSurface } from '../../../src/engines/_shared/raster/surface';

function surface(format: 'u8' | 'u16', values: readonly number[]): RasterSurface {
  const data = format === 'u8' ? new Uint8Array(values) : new Uint16Array(values);
  const result = createRasterSurface({
    width: values.length,
    height: 1,
    channels: 1,
    format,
    layout: 'chunky',
    data,
  });
  if (!result.ok) throw new Error(result.issues[0]?.message ?? 'invalid fixture');
  return result.surface;
}

function convert(source: RasterSurface, format: 'u8' | 'u16'): RasterSurface {
  const result = convertSurface(source, { format, layout: 'chunky' });
  if (!result.ok) throw new Error(result.issues[0]?.message ?? 'conversion failed');
  return result.surface;
}

describe('quantisation round-trip', () => {
  it('round-trips all 256 u8 codes through u16', () => {
    const codes = Array.from({ length: 256 }, (_, index) => index);
    const u8 = surface('u8', codes);
    const u16 = convert(u8, 'u16');
    const back = convert(u16, 'u8');

    for (let code = 0; code < 256; code += 1) {
      expect(readSample(back, code, 0, 0)).toBe(code);
    }
  });

  it('satisfies quantiseU16(x/255) = x*257 for every u8 code', () => {
    for (let code = 0; code < 256; code += 1) {
      expect(quantiseU16(code / 255)).toBe(code * 257);
    }
  });

  it('increments u16 codes by exactly 257 between adjacent u8 codes', () => {
    const u16 = convert(
      surface(
        'u8',
        Array.from({ length: 256 }, (_, i) => i),
      ),
      'u16',
    );

    for (let code = 1; code < 256; code += 1) {
      expect(readSample(u16, code, 0, 0) - readSample(u16, code - 1, 0, 0)).toBe(257);
    }
  });

  it.each([
    [0, 0],
    [1, 0],
    [32767, 127],
    [32768, 128],
    [65534, 255],
    [65535, 255],
  ] as const)('maps u16 %i to u8 %i at a declared boundary', (input, expected) => {
    expect(readSample(convert(surface('u16', [input]), 'u8'), 0, 0, 0)).toBe(expected);
  });

  it('quantises the mathematical midpoint and endpoints of [0,1]', () => {
    expect(quantiseU16(0)).toBe(0);
    expect(quantiseU16(0.5)).toBe(32768);
    expect(quantiseU16(1)).toBe(65535);
  });
});
