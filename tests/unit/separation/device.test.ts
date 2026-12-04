import { describe, expect, it } from 'vitest';
import { separateDeviceCmyk } from '../../../src/engines/separation/device';

function rgb(r: number, g: number, b: number) {
  return { space: 'rgb' as const, r, g, b };
}

describe('independent CMYK numeric references', () => {
  it('matches the naive device algebra for primaries and neutrals', () => {
    const cases = [
      { color: rgb(1, 1, 1), expected: { c: 0, m: 0, y: 0, k: 0 } },
      { color: rgb(0, 0, 0), expected: { c: 0, m: 0, y: 0, k: 1 } },
      { color: rgb(1, 0, 0), expected: { c: 0, m: 1, y: 1, k: 0 } },
      { color: rgb(0, 1, 0), expected: { c: 1, m: 0, y: 1, k: 0 } },
      { color: rgb(0, 0, 1), expected: { c: 1, m: 1, y: 0, k: 0 } },
      { color: rgb(0.5, 0.5, 0.5), expected: { c: 0, m: 0, y: 0, k: 0.5 } },
      { color: rgb(0.25, 0.5, 0.75), expected: { c: 2 / 3, m: 1 / 3, y: 0, k: 0.25 } },
    ];
    for (const { color, expected } of cases) {
      const result = separateDeviceCmyk(color);
      for (const channel of ['c', 'm', 'y', 'k'] as const) {
        expect(result[channel]).toBeCloseTo(expected[channel], 12);
      }
    }
  });

  it('records device provenance and never claims ICC', () => {
    const result = separateDeviceCmyk(rgb(0.25, 0.5, 0.75));
    expect(result.transform.id).toBe('device-rgb-cmyk');
    expect(result.transform.colorimetry).toBe('device-approximation');
    expect(result.transform.icc).toBe(false);
  });

  it('rejects non-normalised input instead of clipping it', () => {
    expect(() => separateDeviceCmyk(rgb(1.2, 0, 0))).toThrow();
    expect(() => separateDeviceCmyk(rgb(Number.NaN, 0, 0))).toThrow();
  });
});
