import { describe, expect, it } from 'vitest';
import {
  MAX_SEPARATION_CHANNELS,
  parseSeparationParams,
} from '../../../src/engines/separation/contracts';

const processProfile = {
  id: 'screen-cmyk-test',
  version: 1,
  useProfileChannels: true as const,
  channels: [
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
  ],
};

const base = {
  profile: processProfile,
  whiteInk: null,
  underbase: null,
  knockout: null,
  trc: null,
  limits: null,
  trapping: null,
  planeFormat: 'u16' as const,
};

describe('separation contracts', () => {
  it('accepts a resolved caller-supplied profile', () => {
    const parsed = parseSeparationParams(base);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.profile.channels).toHaveLength(4);
    expect(parsed.value.planeFormat).toBe('u16');
  });

  it('rejects unresolved, invented or over-wide profiles', () => {
    expect(parseSeparationParams({ ...base, profile: null }).ok).toBe(false);
    expect(parseSeparationParams({ ...base, profile: { ...processProfile, id: '' } }).ok).toBe(
      false,
    );
    expect(
      parseSeparationParams({
        ...base,
        profile: { ...processProfile, useProfileChannels: false },
      }).ok,
    ).toBe(false);
    expect(
      parseSeparationParams({
        ...base,
        profile: {
          ...processProfile,
          channels: Array.from({ length: MAX_SEPARATION_CHANNELS + 1 }, (_, index) => ({
            id: `ch${index}`,
            inkName: `ink${index}`,
            kind: 'spot',
            source: { kind: 'flat', coverage: 1 },
          })),
        },
      }).ok,
    ).toBe(false);
  });

  it('rejects duplicate channel ids and unsupported sources', () => {
    expect(
      parseSeparationParams({
        ...base,
        profile: {
          ...processProfile,
          channels: [processProfile.channels[0], processProfile.channels[0]],
        },
      }).ok,
    ).toBe(false);
    expect(
      parseSeparationParams({
        ...base,
        profile: {
          ...processProfile,
          channels: [{ id: 'icc', inkName: 'icc', kind: 'process', source: { kind: 'icc' } }],
        },
      }).ok,
    ).toBe(false);
  });

  it('rejects TRC and ICC rather than pretending they are implemented', () => {
    const parsed = parseSeparationParams({ ...base, trc: { c: {} } });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.issues[0]).toMatchObject({
      code: 'separation.not_implemented',
      context: { details: { operation: 'trc' } },
    });
  });

  it('validates white ink, underbase, limits and trapping declarations', () => {
    expect(
      parseSeparationParams({
        ...base,
        whiteInk: { enabled: true, source: 'coverage', sourceChannelId: 'k', coverageFloor: 0.1 },
        underbase: { enabled: true, mode: 'choke', chokePx: 1 },
        knockout: { enabled: true },
        limits: { totalMax: 3, channelMax: { c: 1 } },
        trapping: { channelId: 'c', operation: 'expand', inkSide: 'left', distancePx: 1 },
      }).ok,
    ).toBe(true);
    expect(
      parseSeparationParams({
        ...base,
        whiteInk: { enabled: true, source: 'alpha-derived', coverageFloor: 2 },
      }).ok,
    ).toBe(false);
  });
});
