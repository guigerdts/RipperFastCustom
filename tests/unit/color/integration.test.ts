import { describe, expect, it } from 'vitest';
import * as color from '../../../src/engines/color';
import {
  COLOR_ENGINE_VERSION,
  COLOR_TRANSFORM_IDS,
  convertColor,
  type ColorValue,
  type RgbColor,
} from '../../../src/engines/color';

const rgb = (r: number, g: number, b: number): RgbColor => ({ space: 'rgb', r, g, b });
const xyz = (x: number, y: number, z: number): ColorValue => ({ space: 'xyz', x, y, z });
const lab = (l: number, a: number, b: number): ColorValue => ({ space: 'lab', l, a, b });

/**
 * Independent golden: grouped by contractual role rather than copied from the
 * implementation's declaration order. Set comparison makes order irrelevant.
 */
const TRANSFORM_ID_GOLDEN = {
  historical: ['identity', 'device-rgb-cmyk'],
  transferPrimitives: ['srgb-decode', 'srgb-encode'],
  colorimetricPrimitives: ['srgb-xyz', 'xyz-srgb', 'xyz-lab', 'lab-xyz', 'lab-lch', 'lch-lab'],
  devicePrimitives: ['rgb-hsb', 'hsb-rgb'],
  colorimetricComposites: ['srgb-xyz-lab', 'lab-xyz-srgb', 'srgb-xyz-lab-lch', 'lch-lab-xyz-srgb'],
  deviceComposites: [
    'lch-lab-xyz-srgb-hsb',
    'hsb-srgb-xyz-lab-lch',
    'xyz-srgb-hsb',
    'hsb-srgb-xyz',
  ],
} as const;

const GOLDEN_IDS: readonly string[] = Object.values(TRANSFORM_ID_GOLDEN).flat();

describe('Color Science v2 integration', () => {
  it('keeps the engine version at 2 and matches an independent id golden', () => {
    expect(COLOR_ENGINE_VERSION).toBe('2');
    expect(GOLDEN_IDS.length).toBe(new Set(GOLDEN_IDS).size);
    expect(COLOR_TRANSFORM_IDS.length).toBe(GOLDEN_IDS.length);
    expect(new Set(COLOR_TRANSFORM_IDS)).toEqual(new Set(GOLDEN_IDS));
    expect(TRANSFORM_ID_GOLDEN.historical).toEqual(['identity', 'device-rgb-cmyk']);
  });

  it.each(GOLDEN_IDS)(
    'records transform %s with version 2, icc false and a declared colorimetry',
    (id) => {
      const key = `${id.toUpperCase().replace(/-/g, '_')}_TRANSFORM` as keyof typeof color;
      const transform = color[key];
      expect(transform).toBeDefined();
      expect(transform).toMatchObject({ id, version: '2', icc: false });
      expect(['none', 'device-approximation', 'colorimetric']).toContain(
        (transform as { colorimetry: string }).colorimetry,
      );
    },
  );

  it('dispatches every primitive conversion with an explicit transform id', () => {
    const cases: ReadonlyArray<readonly [ColorValue, color.ColorSpace, string]> = [
      [rgb(1, 0, 0), 'xyz', 'srgb-xyz'],
      [xyz(0.4124564, 0.2126729, 0.0193339), 'rgb', 'xyz-srgb'],
      [xyz(1, 1, 1), 'lab', 'xyz-lab'],
      [lab(50, 20, -10), 'xyz', 'lab-xyz'],
      [lab(50, 20, -10), 'lch', 'lab-lch'],
      [{ space: 'lch', l: 50, c: 20, h: 30 }, 'lab', 'lch-lab'],
      [rgb(1, 0, 0), 'hsb', 'rgb-hsb'],
      [{ space: 'hsb', h: 120, s: 1, b: 1 }, 'rgb', 'hsb-rgb'],
    ];
    for (const [source, target, id] of cases) {
      const result = convertColor({ source, target });
      expect(result.status).toBe('converted');
      if (result.status !== 'converted') continue;
      expect(result.transform.id).toBe(id);
      expect(result.transform.version).toBe('2');
      expect(result.transform.icc).toBe(false);
    }
  });

  it('dispatches declared composite paths without implicit conversions', () => {
    const cases: ReadonlyArray<readonly [ColorValue, color.ColorSpace, string]> = [
      [rgb(0.5, 0.25, 0.1), 'lab', 'srgb-xyz-lab'],
      [lab(50, 20, -10), 'rgb', 'lab-xyz-srgb'],
      [rgb(0.5, 0.25, 0.1), 'lch', 'srgb-xyz-lab-lch'],
      [{ space: 'lch', l: 50, c: 20, h: 30 }, 'rgb', 'lch-lab-xyz-srgb'],
      [{ space: 'hsb', h: 120, s: 1, b: 1 }, 'lch', 'hsb-srgb-xyz-lab-lch'],
      [xyz(0.5, 0.5, 0.5), 'hsb', 'xyz-srgb-hsb'],
      [{ space: 'hsb', h: 0, s: 1, b: 1 }, 'xyz', 'hsb-srgb-xyz'],
    ];
    for (const [source, target, id] of cases) {
      const result = convertColor({ source, target });
      expect(result.status).toBe('converted');
      if (result.status !== 'converted') continue;
      expect(result.transform.id).toBe(id);
    }
  });

  it('preserves the historical identity and RGB<->CMYK semantics', () => {
    const identity = convertColor({ source: rgb(0.2, 0.4, 0.6), target: 'rgb' });
    const cmyk = convertColor({ source: rgb(1, 0, 0), target: 'cmyk' });
    expect(identity.status).toBe('converted');
    expect(cmyk.status).toBe('converted');
    if (identity.status !== 'converted' || cmyk.status !== 'converted') return;
    expect(identity.transform.id).toBe('identity');
    expect(identity.color).toEqual(rgb(0.2, 0.4, 0.6));
    expect(cmyk.transform.id).toBe('device-rgb-cmyk');
    expect(cmyk.color).toEqual({ space: 'cmyk', c: 0, m: 1, y: 1, k: 0 });
  });

  it('rejects a pair outside the static table instead of inventing a path', () => {
    const result = convertColor({
      source: { space: 'cmyk', c: 0, m: 1, y: 1, k: 0 },
      target: 'lab',
    });
    expect(result.status).toBe('rejected');
  });

  it('chains RGB -> XYZ -> Lab -> LCH', () => {
    const toXyz = convertColor({ source: rgb(1, 0, 0), target: 'xyz' });
    expect(toXyz.status).toBe('converted');
    if (toXyz.status !== 'converted') return;
    const toLab = convertColor({ source: toXyz.color, target: 'lab' });
    expect(toLab.status).toBe('converted');
    if (toLab.status !== 'converted') return;
    const toLch = convertColor({ source: toLab.color, target: 'lch' });
    expect(toLch.status).toBe('converted');
    if (toLch.status !== 'converted') return;
    expect(toLch.color).toMatchObject({
      space: 'lch',
      l: expect.any(Number),
      c: expect.any(Number),
    });
  });

  it('chains LCH -> Lab -> XYZ -> RGB', () => {
    const toLab = convertColor({ source: { space: 'lch', l: 50, c: 20, h: 30 }, target: 'lab' });
    expect(toLab.status).toBe('converted');
    if (toLab.status !== 'converted') return;
    const toXyz = convertColor({ source: toLab.color, target: 'xyz' });
    expect(toXyz.status).toBe('converted');
    if (toXyz.status !== 'converted') return;
    const toRgb = convertColor({ source: toXyz.color, target: 'rgb' });
    expect(toRgb.status).toBe('converted');
  });

  it('keeps out-of-gamut results discriminated in the dispatch', () => {
    const linear = convertColor({ source: xyz(1, 1, 1), target: 'rgb' });
    expect(linear.status).toBe('out-of-gamut');
    if (linear.status !== 'out-of-gamut') return;
    expect(linear.extended.space).toBe('rgb-linear-extended');

    const hsb = convertColor({ source: { space: 'lch', l: 100, c: 150, h: 40 }, target: 'hsb' });
    expect(hsb.status).toBe('out-of-gamut');
    if (hsb.status !== 'out-of-gamut') return;
    expect(hsb.extended.space).toBe('rgb-linear-extended');
  });

  it('keeps mono and balance integrated with their device carriers', () => {
    const mono = color.toMonochrome(rgb(1, 0, 0), {
      red: 1,
      yellow: 0,
      green: 0,
      cyan: 0,
      blue: 0,
      magenta: 0,
      constant: 1,
    });
    expect(mono.status).toBe('out-of-gamut');
    if (mono.status === 'out-of-gamut') expect(mono.extended.space).toBe('rgb-extended');

    const balance = color.balanceColor(rgb(1, 0, 0), {
      mode: 'manual',
      gain: [2, 1, 1],
      offset: [0, 0, 0],
      gamma: [2, 1, 1],
      temperature: 0,
      tint: 0,
    });
    expect(balance.status).toBe('out-of-gamut');
    if (balance.status === 'out-of-gamut') expect(balance.extended.space).toBe('rgb-extended');
  });

  it('keeps surface, spaces, encoding, policy and provenance associated after materialization', () => {
    const result = color.materializeColorToSurface(
      {
        space: 'rgb-linear-extended',
        r: -0.5,
        g: 1.5,
        b: 0.25,
        overflow: ['r', 'g'],
        gamut: 'out',
      },
      { width: 1, height: 1, channels: 3, format: 'f32', layout: 'planar', space: 'rgb-linear' },
      { mode: 'preserve-f32' },
    );
    expect(result.status).toBe('materialized');
    if (result.status !== 'materialized') return;
    expect(result.surface.format).toBe('f32');
    expect(result.targetSpace).toBe('rgb-linear');
    expect(result.encoding).toBe('linear');
    expect(result.sourceCarrier).toBe('extended-linear');
    expect(result.policy).toEqual({ mode: 'preserve-f32' });
  });

  it('does not expose internal helpers through the public barrel', () => {
    const internals = [
      'parseXyz',
      'parseLab',
      'validateNormalizedChannels',
      'readTriple',
      'allocate',
      'writeNormalized',
      'createRasterSurface',
      'convertSurface',
    ];
    for (const name of internals) expect(Object.keys(color)).not.toContain(name);
  });

  it('computes deltaE76 through the public seam', () => {
    const result = color.deltaE76(lab(0, 0, 0), lab(3, 4, 0));
    expect(result.status).toBe('computed');
    if (result.status !== 'computed') return;
    expect(result.value).toBe(5);
  });

  it('treats sRGB transfer ids as internal provenance, not dispatcher branches', () => {
    const result = convertColor({ source: rgb(1, 0, 0), target: 'xyz' });
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.transform.id).toBe('srgb-xyz');
    expect(['srgb-decode', 'srgb-encode']).not.toContain(result.transform.id);
    expect(color.SRGB_DECODE_TRANSFORM.colorimetry).toBe('colorimetric');
    expect(color.SRGB_ENCODE_TRANSFORM.colorimetry).toBe('colorimetric');
  });

  it('demonstrates numeric results for RGB -> XYZ -> Lab -> LCH', () => {
    const toXyz = convertColor({ source: rgb(1, 0, 0), target: 'xyz' });
    expect(toXyz.status).toBe('converted');
    if (toXyz.status !== 'converted') return;
    const toLab = convertColor({ source: toXyz.color, target: 'lab' });
    expect(toLab.status).toBe('converted');
    if (toLab.status !== 'converted') return;
    const toLch = convertColor({ source: toLab.color, target: 'lch' });
    expect(toLch.status).toBe('converted');
    if (toLch.status !== 'converted') return;

    // Independent published reference for sRGB red under D65 / CIE 1931 2°.
    expect(toLab.color).toMatchObject({ space: 'lab' });
    expect((toLab.color as { l: number }).l).toBeCloseTo(53.24, 1);
    expect((toLab.color as { a: number }).a).toBeCloseTo(80.09, 1);
    expect((toLab.color as { b: number }).b).toBeCloseTo(67.2, 1);
    expect((toLch.color as { c: number }).c).toBeCloseTo(104.16, 0);
    expect((toLch.color as { h: number }).h).toBeCloseTo(40, 0);
  });

  it('demonstrates numeric results for LCH -> Lab -> XYZ -> RGB', () => {
    const toLab = convertColor({
      source: { space: 'lch', l: 53.24, c: 104.16, h: 40 },
      target: 'lab',
    });
    expect(toLab.status).toBe('converted');
    if (toLab.status !== 'converted') return;
    const toXyz = convertColor({ source: toLab.color, target: 'xyz' });
    expect(toXyz.status).toBe('converted');
    if (toXyz.status !== 'converted') return;
    const toRgb = convertColor({ source: toXyz.color, target: 'rgb' });
    expect(toRgb.status).toBe('converted');
    if (toRgb.status !== 'converted') return;

    expect((toRgb.color as { r: number }).r).toBeCloseTo(1, 1);
    expect((toRgb.color as { g: number }).g).toBeCloseTo(0, 1);
    expect((toRgb.color as { b: number }).b).toBeCloseTo(0, 1);
  });

  it('demonstrates an in-gamut neutral chain and an out-of-gamut extended result', () => {
    const white = convertColor({ source: rgb(1, 1, 1), target: 'lab' });
    expect(white.status).toBe('converted');
    if (white.status !== 'converted') return;
    const neutralLch = convertColor({ source: white.color, target: 'lch' });
    expect(neutralLch.status).toBe('converted');
    if (neutralLch.status !== 'converted') return;
    // Seven-decimal matrices leave ~1.8e-5 chroma on D65 white; this is
    // above the LCH achromatic threshold, so the hue is legitimately numeric.
    expect((neutralLch.color as { c: number }).c).toBeLessThan(1e-4);

    const out = convertColor({ source: { space: 'lch', l: 100, c: 150, h: 40 }, target: 'hsb' });
    expect(out.status).toBe('out-of-gamut');
    if (out.status !== 'out-of-gamut') return;
    const components = [out.extended.r, out.extended.g, out.extended.b];
    expect(components.some((value) => value < 0 || value > 1)).toBe(true);
  });
});
