import { describe, expect, it } from 'vitest';
import { parseScreeningParams } from '../../../src/engines/screening/contracts';

const channel = {
  channelId: 'c',
  method: 'am' as const,
  lpi: 55,
  angle: 15,
  dotShape: 'round' as const,
  trc: null,
  limits: null,
};

const base = {
  profileId: 'screen-55',
  profileVersion: '1',
  processKind: 'screen-printing',
  dpi: 300,
  ppi: 300,
  channels: [channel],
  preview: null,
};

describe('screening contracts', () => {
  it('accepts an explicit AM configuration', () => {
    const parsed = parseScreeningParams(base);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.channels[0]).toEqual(channel);
  });

  it('rejects FM with a typed unsupported error', () => {
    const parsed = parseScreeningParams({ ...base, channels: [{ ...channel, method: 'fm' }] });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.issues[0]).toMatchObject({
      code: 'screening.fm_unsupported',
      context: { details: { operation: 'channel' } },
    });
  });

  it('rejects invalid LPI, angle, dot shape and resolutions', () => {
    const cases = [
      { ...base, channels: [{ ...channel, lpi: 0 }] },
      { ...base, channels: [{ ...channel, angle: Number.NaN }] },
      { ...base, channels: [{ ...channel, dotShape: 'diamond' }] },
      { ...base, dpi: 0 },
      { ...base, ppi: -1 },
      { ...base, channels: [] },
    ];
    for (const value of cases) expect(parseScreeningParams(value).ok).toBe(false);
  });

  it('passes existing TRC and reproduction limits through without inventing curves', () => {
    const trc = {
      points: [
        { input: 0, output: 0 },
        { input: 1, output: 1 },
      ],
      interpolation: 'linear' as const,
    };
    const limits = { a_wf: 0.1, a_vf: 0.9 };
    const parsed = parseScreeningParams({
      ...base,
      channels: [{ ...channel, trc, limits }],
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.channels[0]?.trc).toEqual(trc);
    expect(parsed.value.channels[0]?.limits).toEqual(limits);
  });
});
