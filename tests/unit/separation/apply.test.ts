import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  type RasterSurface,
} from '../../../src/engines/_shared/raster/surface';
import { applySeparation } from '../../../src/engines/separation/apply';
import type { SeparationParams } from '../../../src/engines/separation/contracts';

function surface(
  values: readonly number[],
  width = values.length / 3,
  channels = 3,
  format: 'u8' | 'f32' = 'f32',
): RasterSurface {
  const data = format === 'u8' ? new Uint8Array(values) : new Float32Array(values);
  const created = createRasterSurface({
    width,
    height: 1,
    channels,
    format,
    layout: 'chunky',
    data,
  });
  if (!created.ok) throw new Error('invalid fixture');
  return created.surface;
}

const cmykChannels = [
  {
    id: 'c',
    inkName: 'cyan',
    kind: 'process' as const,
    source: { kind: 'cmyk' as const, ink: 'c' as const },
  },
  {
    id: 'm',
    inkName: 'magenta',
    kind: 'process' as const,
    source: { kind: 'cmyk' as const, ink: 'm' as const },
  },
  {
    id: 'y',
    inkName: 'yellow',
    kind: 'process' as const,
    source: { kind: 'cmyk' as const, ink: 'y' as const },
  },
  {
    id: 'k',
    inkName: 'black',
    kind: 'process' as const,
    source: { kind: 'cmyk' as const, ink: 'k' as const },
  },
];

const base: SeparationParams = {
  profile: { id: 'test-profile', version: 1, useProfileChannels: true, channels: cmykChannels },
  whiteInk: null,
  underbase: null,
  knockout: null,
  trc: null,
  limits: null,
  trapping: null,
  planeFormat: 'f32',
};

function plane(
  result: Extract<ReturnType<typeof applySeparation>, { status: 'applied' }>,
  id: string,
) {
  return result.planes.find((candidate) => candidate.id === id);
}

describe('separation application', () => {
  it('produces numeric device-CMYK planes with declared provenance', () => {
    const result = applySeparation(surface([0.25, 0.5, 0.75]), base);
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(plane(result, 'k')?.data[0]).toBeCloseTo(0.25, 6);
    expect(plane(result, 'c')?.data[0]).toBeCloseTo(2 / 3, 6);
    expect(plane(result, 'm')?.data[0]).toBeCloseTo(1 / 3, 6);
    expect(plane(result, 'y')?.data[0]).toBeCloseTo(0, 6);
    expect(result.transforms[0]).toMatchObject({ id: 'device-rgb-cmyk', icc: false });
  });

  it('supports channel-preserving and flat spot channels', () => {
    const channelParams: SeparationParams = {
      ...base,
      profile: {
        ...base.profile,
        channels: [
          {
            id: 'r',
            inkName: 'red-channel',
            kind: 'process',
            source: { kind: 'rgb', channel: 'r' },
          },
          {
            id: 'spot',
            inkName: 'spot-orange',
            kind: 'spot',
            source: { kind: 'flat', coverage: 0.6 },
          },
        ],
      },
    };
    const result = applySeparation(surface([0.25, 0.5, 0.75]), channelParams);
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(plane(result, 'r')?.data[0]).toBeCloseTo(0.25, 6);
    expect(plane(result, 'spot')?.data[0]).toBeCloseTo(0.6, 6);
    expect(plane(result, 'spot')?.kind).toBe('spot');
  });

  it('derives white ink and underbase from coverage, not alpha', () => {
    const params: SeparationParams = {
      ...base,
      whiteInk: { enabled: true, source: 'coverage', sourceChannelId: 'k', coverageFloor: 0 },
      underbase: { enabled: true, mode: 'choke', chokePx: 1 },
    };
    const result = applySeparation(surface([0, 0, 0]), params);
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(plane(result, 'white')?.data[0]).toBeCloseTo(1, 6);
    expect(plane(result, 'underbase')?.data[0]).toBeCloseTo(1, 6);
  });

  it('knocks spot coverage out from underneath process ink', () => {
    const params: SeparationParams = {
      ...base,
      profile: {
        ...base.profile,
        channels: [
          { id: 'spot', inkName: 'flat', kind: 'spot', source: { kind: 'flat', coverage: 1 } },
          { id: 'k', inkName: 'black', kind: 'process', source: { kind: 'cmyk', ink: 'k' } },
        ],
      },
      knockout: { enabled: true },
    };
    const result = applySeparation(surface([0.5, 0.5, 0.5]), params);
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(plane(result, 'spot')?.data[0]).toBeCloseTo(0.5, 6);
  });

  it('enforces TAC and per-channel limits without silent clipping', () => {
    const tac = applySeparation(surface([1, 0, 0]), {
      ...base,
      limits: { totalMax: 1.5 },
    });
    expect(tac.status).toBe('rejected');
    if (tac.status !== 'rejected') return;
    expect(tac.issues[0]).toMatchObject({
      code: 'separation.ink_limit',
      context: { details: { operation: 'limits' } },
    });

    const channel = applySeparation(surface([1, 0, 0]), {
      ...base,
      limits: { channelMax: { m: 0.5 } },
    });
    expect(channel.status).toBe('rejected');
  });

  it('applies trapping geometry and morphological expansion/choke', () => {
    const params: SeparationParams = {
      ...base,
      profile: {
        ...base.profile,
        channels: [
          { id: 'spot', inkName: 'flat', kind: 'spot', source: { kind: 'flat', coverage: 1 } },
        ],
      },
      trapping: { channelId: 'spot', operation: 'expand', inkSide: 'left', distancePx: 1 },
    };
    const result = applySeparation(surface([0, 0, 0]), params);
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(result.traps[0]).toMatchObject({ channelId: 'spot', signedDistance: 1 });
    expect(plane(result, 'spot')?.data[0]).toBeCloseTo(1, 6);
  });

  it('emits u8, u16 and f32 planes with unchanged dimensions', () => {
    for (const planeFormat of ['u8', 'u16', 'f32'] as const) {
      const result = applySeparation(surface([1, 1, 1], 1, 3, 'u8'), { ...base, planeFormat });
      expect(result.status).toBe('applied');
      if (result.status !== 'applied') continue;
      expect(result.planes[0]?.width).toBe(1);
      expect(result.planes[0]?.height).toBe(1);
      expect(result.planes[0]?.format).toBe(planeFormat);
    }
  });

  it('never turns alpha into a channel implicitly', () => {
    const input = surface([0.25, 0.5, 0.75, 0.4], 1, 4);
    const result = applySeparation(input, {
      ...base,
      profile: {
        ...base.profile,
        channels: [
          { id: 'r', inkName: 'r', kind: 'process', source: { kind: 'rgb', channel: 'r' } },
        ],
      },
    });
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(result.planes.map((item) => item.id)).toEqual(['r']);
  });

  it('rejects resource limits and cancellation', () => {
    const limited = applySeparation(surface([0, 0, 0]), base, {
      limits: { maxPixels: 0, maxMemoryBytes: 1000 },
    });
    expect(limited.status).toBe('rejected');
    if (limited.status !== 'rejected') return;
    expect(limited.issues[0]).toMatchObject({
      code: 'separation.limit_exceeded',
      context: { details: { operation: 'resources' } },
    });

    const cancelled = applySeparation(surface([0, 0, 0]), base, { cancelled: () => true });
    expect(cancelled.status).toBe('rejected');
  });

  it('is deterministic and never mutates the input', () => {
    const input = surface([0.25, 0.5, 0.75, 0.1, 0.2, 0.3], 2);
    const before = Array.from(input.data as Float32Array);
    const first = applySeparation(input, base);
    const second = applySeparation(input, base);
    expect(first.status).toBe('applied');
    expect(second.status).toBe('applied');
    if (first.status !== 'applied' || second.status !== 'applied') return;
    expect(first.planes).toEqual(second.planes);
    expect(Array.from(input.data as Float32Array)).toEqual(before);
  });
});
