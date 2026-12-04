import { describe, expect, it } from 'vitest';
import { applyScreening } from '../../../src/engines/screening/apply';
import type { ScreeningParams } from '../../../src/engines/screening/contracts';

function planes(values: Uint8Array | readonly number[], id = 'c') {
  const data = new Uint8Array(values);
  return {
    status: 'applied' as const,
    planes: [
      {
        id,
        inkName: 'cyan',
        kind: 'process' as const,
        width: 32,
        height: 32,
        format: 'u8' as const,
        data,
      },
    ],
    coverage: {},
    limits: null,
    transforms: [],
    traps: [],
    issues: [],
  };
}

const channel = {
  channelId: 'c',
  method: 'am' as const,
  lpi: 55,
  angle: 15,
  dotShape: 'round' as const,
  trc: null,
  limits: null,
};

const base: ScreeningParams = {
  profileId: 'screen-55',
  profileVersion: '1',
  processKind: 'screen-printing',
  dpi: 300,
  ppi: 300,
  channels: [channel],
  preview: null,
};

describe('screening application', () => {
  it('rasterises full and empty coverage as reference patterns', () => {
    for (const [value, expected] of [
      [255, 1],
      [0, 0],
    ] as const) {
      const result = applyScreening(planes(new Uint8Array(32 * 32).fill(value)), base);
      expect(result.status).toBe('applied');
      if (result.status !== 'applied') return;
      const raster = result.result.rasters[0];
      expect(raster?.bitsPerPixel).toBe(1);
      expect(raster?.data.length).toBe(32 * 32);
      expect(Array.from(raster?.data ?? []).every((sample) => sample === expected)).toBe(true);
    }
  });

  it('preserves channel configuration, dimensions and provenance in the snapshot', () => {
    const result = applyScreening(planes(new Uint8Array(32 * 32).fill(128)), base);
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    const snapshot = result.result.snapshot;
    expect(snapshot.channels[0]).toMatchObject({
      channelId: 'c',
      frequency: 55,
      angle: 15,
      dotShape: 'round',
    });
    expect(snapshot.output).toMatchObject({ dpi: 300, lpi: 55 });
    expect(result.result.rasters[0]?.width).toBe(32);
    expect(result.result.rasters[0]?.height).toBe(32);
  });

  it('screens multiple channels with independent angles and frequencies', () => {
    const input = {
      status: 'applied' as const,
      planes: [
        {
          id: 'c',
          inkName: 'cyan',
          kind: 'process' as const,
          width: 32,
          height: 32,
          format: 'u8' as const,
          data: new Uint8Array(32 * 32).fill(128),
        },
        {
          id: 'm',
          inkName: 'magenta',
          kind: 'process' as const,
          width: 32,
          height: 32,
          format: 'u8' as const,
          data: new Uint8Array(32 * 32).fill(200),
        },
      ],
      coverage: {},
      limits: null,
      transforms: [],
      traps: [],
      issues: [],
    };
    const result = applyScreening(input, {
      ...base,
      channels: [
        channel,
        { ...channel, channelId: 'm', lpi: 60, angle: 75, dotShape: 'elliptical' },
      ],
    });
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(result.result.rasters.map((raster) => raster.channelId)).toEqual(['c', 'm']);
    expect(result.result.snapshot.channels.map((entry) => entry.angle)).toEqual([15, 75]);
  });

  it('is deterministic: identical rasters and canonical snapshot hash', () => {
    const input = planes(new Uint8Array(32 * 32).fill(160));
    const first = applyScreening(input, base);
    const second = applyScreening(input, base);
    expect(first.status).toBe('applied');
    expect(second.status).toBe('applied');
    if (first.status !== 'applied' || second.status !== 'applied') return;
    expect(first.result.rasters).toEqual(second.result.rasters);
    expect(first.result.snapshot.hash).toBe(second.result.snapshot.hash);
  });

  it('applies an existing TRC and reproduction limits', () => {
    const result = applyScreening(planes(new Uint8Array(32 * 32).fill(255)), {
      ...base,
      channels: [
        {
          ...channel,
          trc: {
            points: [
              { input: 0, output: 0 },
              { input: 1, output: 0 },
            ],
            interpolation: 'linear',
          },
          limits: { a_wf: 0.2, a_vf: 0.8 },
        },
      ],
    });
    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(result.result.snapshot.channels[0]?.trcApplied).toBe(true);
    expect(result.result.snapshot.channels[0]?.limitsApplied).toBe(true);
    expect(Array.from(result.result.rasters[0]?.data ?? []).every((sample) => sample === 0)).toBe(
      true,
    );
  });

  it('rejects a channel without a matching separated plane', () => {
    const result = applyScreening(planes(new Uint8Array(32 * 32).fill(128), 'k'), base);
    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(result.issues[0]).toMatchObject({
      code: 'screening.channel_mismatch',
      context: { details: { operation: 'channels' } },
    });
  });

  it('enforces resource limits and cancellation', () => {
    const limited = applyScreening(planes(new Uint8Array(32 * 32).fill(128)), base, {
      limits: { maxPixels: 32, maxMemoryBytes: 1_000_000 },
    });
    expect(limited.status).toBe('rejected');
    if (limited.status !== 'rejected') return;
    expect(limited.issues[0]).toMatchObject({
      code: 'screening.limit_exceeded',
      context: { details: { operation: 'resources' } },
    });

    const cancelled = applyScreening(planes(new Uint8Array(32 * 32).fill(128)), base, {
      cancelled: () => true,
    });
    expect(cancelled.status).toBe('cancelled');
  });
});
