import { describe, expect, it } from 'vitest';
import { validProfile } from '../../../helpers/profileFixtures';
import {
  createBlankProfile,
  nextChannelId,
  nextProfileId,
  withChannel,
  withChannelAdded,
  withChannelRemoved,
  withConstraints,
  withIdentity,
  withMetadata,
  withNewChannel,
  withOutput,
  withSeparation,
} from '../../../../src/modules/halftone-studio/profiles/editing';
import { validateProfileDocument } from '../../../../src/modules/halftone-studio/profiles/validation';
import { hasProfileErrors } from '../../../../src/modules/halftone-studio/profiles/diagnostics';

const NOW = '2026-02-01T10:00:00.000Z';

describe('blank profile', () => {
  it('is valid and carries exactly one tone ink', () => {
    const blank = createBlankProfile({ id: 'profile-1', name: 'New profile', now: NOW });
    expect(validateProfileDocument(blank)).toEqual([]);
    expect(blank.channels).toHaveLength(1);
    expect(blank.channels[0]?.inkName).toBe('Ink 1');
    expect(blank.metadata.createdAt).toBe(NOW);
    expect(blank.metadata.updatedAt).toBe(NOW);
  });

  it('uses the requested process kind and defaults the rest', () => {
    const blank = createBlankProfile({
      id: 'profile-2',
      name: 'DTF job',
      processKind: 'dtf',
      now: NOW,
    });
    expect(blank.processKind).toBe('dtf');
    expect(blank.output.dpi).toBe(1200);
    expect(blank.separation.mode).toBe('channel-preserving');
  });
});

describe('document updaters', () => {
  it('never mutate the input or the timestamps', () => {
    const base = validProfile();
    const next = withMetadata(base, { name: 'Renamed' });
    expect(next).not.toBe(base);
    expect(base.metadata.name).toBe('CMYK 55 LPI');
    expect(next.metadata.name).toBe('Renamed');
    expect(next.metadata.updatedAt).toBe(base.metadata.updatedAt);
  });

  it('replace identity, output and constraints', () => {
    const base = validProfile();
    const next = withConstraints(
      withOutput(withIdentity(base, { version: '2', processKind: 'dtf' }), {
        dpi: 2400,
        allowedResolutions: [2400],
      }),
      { minimumCellPixels: 8 },
    );

    expect(next.version).toBe('2');
    expect(next.processKind).toBe('dtf');
    expect(next.output).toEqual({ dpi: 2400, allowedResolutions: [2400] });
    expect(next.constraints.minimumCellPixels).toBe(8);
    expect(next.constraints.minimumInputSamplesPerScreenLine).toBe(2);
  });

  it('keeps a null allowedResolutions unless it is replaced', () => {
    const base = validProfile({ output: { dpi: 1200, allowedResolutions: null } });
    expect(withOutput(base, { dpi: 900 }).output.allowedResolutions).toBeNull();
  });

  const SEPARATION = {
    mode: 'linear-mixing',
    matrix: [
      [1, 0, 0],
      [0, 1, 0],
    ],
  } as const;

  it('replace the separation without touching channels', () => {
    const base = validProfile();
    const next = withSeparation(base, SEPARATION);
    expect(next.separation).toEqual(SEPARATION);
    expect(next.channels).toBe(base.channels);
  });
});

describe('channel updaters', () => {
  it('update one channel and merge its screening patch', () => {
    const base = validProfile();
    const next = withChannel(base, 'c', {
      inkName: 'spot-orange',
      displayColor: '#ff8800',
      screening: { lpi: 85 },
    });

    const cyan = next.channels.find((channel) => channel.id === 'c');
    expect(cyan?.inkName).toBe('spot-orange');
    expect(cyan?.displayColor).toBe('#ff8800');
    expect(cyan?.screening).toEqual({ lpi: 85, angle: 15, dotShape: 'round' });
    expect(base.channels[0]?.inkName).toBe('cyan');
  });

  it('ignore an unknown channel id', () => {
    const base = validProfile();
    expect(withChannel(base, 'missing', { inkName: 'nope' })).toBe(base);
  });

  it('add and remove channels by id', () => {
    const base = validProfile();
    const added = withChannelAdded(base, {
      id: 'o',
      inkName: 'orange',
      dataKind: 'tone',
      displayColor: null,
      screening: { lpi: 55, angle: 30, dotShape: 'round' },
    });
    expect(added.channels).toHaveLength(5);

    const removed = withChannelRemoved(added, 'o');
    expect(removed.channels.map((channel) => channel.id)).toEqual(['c', 'm', 'y', 'k']);
  });

  it('report a channel a separation still targets instead of rewriting it', () => {
    const base = validProfile();
    const issues = validateProfileDocument(withChannelRemoved(base, 'c'));
    expect(issues.map((issue) => issue.code)).toEqual(['separation.channel_map_unknown']);
    expect(hasProfileErrors(issues)).toBe(true);
  });

  it('add a channel with a unique id and ink name', () => {
    const base = validProfile();
    const { document, channel } = withNewChannel(base);
    expect(channel.id).toBe('ink-5');
    expect(channel.inkName).toBe('Ink 5');
    expect(document.channels).toHaveLength(5);
    expect(new Set(document.channels.map((entry) => entry.id)).size).toBe(5);
    expect(new Set(document.channels.map((entry) => entry.inkName)).size).toBe(5);
  });

  it('pick the first free channel id', () => {
    const base = validProfile();
    expect(nextChannelId(base)).toBe('ink-5');
    expect(nextChannelId(withChannelAdded(base, { ...base.channels[0]!, id: 'ink-5' }))).toBe(
      'ink-6',
    );
  });

  it('pick the first free profile id', () => {
    expect(nextProfileId([])).toBe('profile-1');
    expect(nextProfileId(['profile-1'])).toBe('profile-2');
    expect(nextProfileId(['profile-2'])).toBe('profile-3');
  });
});
