import { describe, expect, it } from 'vitest';
import {
  RGB_HSB_ROUND_TRIP_TOLERANCE,
  hsbToRgb,
  rgbToHsb,
} from '../../../../src/engines/color/spaces/hsb';

const rgb = (r: number, g: number, b: number) => ({ space: 'rgb' as const, r, g, b });
const hsb = (h: number, s: number, b: number) => ({ space: 'hsb' as const, h, s, b });
const codes = (issues: readonly { code: string }[]) => issues.map((issue) => issue.code);

describe('RGB <-> HSB', () => {
  it('declares the explicit round-trip tolerance', () => {
    expect(RGB_HSB_ROUND_TRIP_TOLERANCE).toBe(1e-12);
  });

  it.each([
    [rgb(1, 0, 0), 0],
    [rgb(0, 1, 0), 120],
    [rgb(0, 0, 1), 240],
  ])('maps RGB primary %j to HSB hue %i degrees', (input, hue) => {
    const result = rgbToHsb(input);
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color.h).toBeCloseTo(hue as number, 12);
    expect(result.color.s).toBeCloseTo(1, 12);
    expect(result.color.b).toBeCloseTo(1, 12);
  });

  it.each([
    [rgb(1, 1, 0), 60],
    [rgb(0, 1, 1), 180],
    [rgb(1, 0, 1), 300],
  ])('maps RGB secondary %j to HSB hue %i degrees', (input, hue) => {
    const result = rgbToHsb(input);
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color.h).toBeCloseTo(hue as number, 12);
  });

  it.each([
    [rgb(0, 0, 0), 0, 0, 0],
    [rgb(1, 1, 1), 0, 0, 1],
    [rgb(0.5, 0.5, 0.5), 0, 0, 0.5],
  ])('maps achromatic %j to hue 0 and zero saturation', (input, h, s, b) => {
    const result = rgbToHsb(input);
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color).toEqual({ space: 'hsb', h, s, b });
  });

  it('keeps hue in [0,360) and normalizes out-of-range HSB hue on input', () => {
    for (const angle of [-90, 270, 630]) {
      const result = hsbToRgb(hsb(angle, 1, 1));
      expect(result.status).toBe('converted');
      if (result.status !== 'converted') continue;
      const back = rgbToHsb(result.color);
      expect(back.status).toBe('converted');
      if (back.status !== 'converted') continue;
      expect(back.color.h).toBeCloseTo(270, 12);
      expect(back.color.h).toBeGreaterThanOrEqual(0);
      expect(back.color.h).toBeLessThan(360);
    }
  });

  it('respects saturation and brightness boundaries', () => {
    const pairs: ReadonlyArray<readonly [number, number]> = [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ];
    for (const [s, b] of pairs) {
      const result = hsbToRgb(hsb(0, s, b));
      expect(result.status).toBe('converted');
      if (result.status !== 'converted') continue;
      expect(result.color.r).toBeGreaterThanOrEqual(0);
      expect(result.color.r).toBeLessThanOrEqual(1);
      expect(result.color.g).toBeGreaterThanOrEqual(0);
      expect(result.color.g).toBeLessThanOrEqual(1);
      expect(result.color.b).toBeGreaterThanOrEqual(0);
      expect(result.color.b).toBeLessThanOrEqual(1);
    }
  });

  it('round-trips RGB through HSB within the declared tolerance', () => {
    for (const r of [0, 0.1, 0.25, 0.5, 0.9, 1]) {
      for (const g of [0, 0.25, 0.5, 1]) {
        for (const b of [0, 0.5, 1]) {
          const toHsb = rgbToHsb(rgb(r, g, b));
          expect(toHsb.status).toBe('converted');
          if (toHsb.status !== 'converted') continue;
          const back = hsbToRgb(toHsb.color);
          expect(back.status).toBe('converted');
          if (back.status !== 'converted') continue;
          expect(Math.abs(back.color.r - r)).toBeLessThanOrEqual(RGB_HSB_ROUND_TRIP_TOLERANCE);
          expect(Math.abs(back.color.g - g)).toBeLessThanOrEqual(RGB_HSB_ROUND_TRIP_TOLERANCE);
          expect(Math.abs(back.color.b - b)).toBeLessThanOrEqual(RGB_HSB_ROUND_TRIP_TOLERANCE);
        }
      }
    }
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY])('rejects non-finite RGB %s', (value) => {
    const result = rgbToHsb(rgb(value, 0, 0));
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(codes(result.issues)).toContain('color.non_finite_channel');
  });

  it('rejects non-finite HSB hue', () => {
    const result = hsbToRgb(hsb(Number.NaN, 1, 1));
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(codes(result.issues)).toContain('color.non_finite_channel');
  });

  it.each([
    ['s', 1.1],
    ['b', -0.1],
  ] as const)('rejects out-of-range %s without clipping', (channel, value) => {
    const input = channel === 's' ? hsb(0, value as number, 1) : hsb(0, 1, value as number);
    const result = hsbToRgb(input);
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(codes(result.issues)).toContain('color.channel_out_of_range');
  });

  it('keeps HSB hue convention separate from LCH hue', () => {
    const red = rgbToHsb(rgb(1, 0, 0));
    expect(red.status).toBe('converted');
    if (red.status !== 'converted') return;
    // LCH red is approximately 40 degrees; HSB red is exactly 0 by definition.
    expect(red.color.h).toBe(0);
  });
});
