/**
 * Immutable editing operations for a production-profile document.
 *
 * Every operation returns a new document and never mutates the one it receives.
 * None of them touch `metadata.createdAt` or `metadata.updatedAt`: the workspace
 * owns the clock and stamps an edit only when it is accepted, so comparing a
 * draft with its stored version stays meaningful while the operator types.
 *
 * These helpers are host-independent presentation logic, not a second validator.
 * They preserve the separation they are given and let `validation.ts` report the
 * consequences of an edit instead of guessing at the operator's intent.
 */

import type {
  ChannelScreening,
  ProfileChannel,
  ProfileConstraints,
  ProfileMetadata,
  ProfileOutput,
  ProfileSeparation,
  ProductionProfileDocument,
} from './model';
import { PROFILE_SCHEMA_VERSION } from './model';

export interface BlankProfileInput {
  readonly id: string;
  readonly name: string;
  readonly processKind?: string;
  /** ISO 8601 timestamp stamped into `createdAt` and `updatedAt`. */
  readonly now: string;
}

const DEFAULT_DPI = 1200;
const DEFAULT_LPI = 55;
const DEFAULT_ANGLE = 45;

function defaultChannel(id: string, inkName: string): ProfileChannel {
  return {
    id,
    inkName,
    dataKind: 'tone',
    displayColor: null,
    screening: { lpi: DEFAULT_LPI, angle: DEFAULT_ANGLE, dotShape: 'round' },
  };
}

/**
 * A minimal, valid starting document: one tone ink and a channel-preserving
 * separation from a single gray source. It is a form default, not a physical
 * preset — every value is visible and editable, and saving it is an explicit
 * operator decision.
 */
export function createBlankProfile(input: BlankProfileInput): ProductionProfileDocument {
  const inkId = 'ink-1';
  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    id: input.id,
    version: '1',
    processKind: input.processKind ?? 'screen-printing',
    metadata: {
      name: input.name,
      description: null,
      createdAt: input.now,
      updatedAt: input.now,
    },
    output: { dpi: DEFAULT_DPI, allowedResolutions: null },
    constraints: { minimumCellPixels: null, minimumInputSamplesPerScreenLine: null },
    separation: { mode: 'channel-preserving', channelMap: { gray: inkId } },
    channels: [defaultChannel(inkId, 'Ink 1')],
  };
}

/** Replaces identity fields. `id` changes are the caller's responsibility. */
export function withIdentity(
  document: ProductionProfileDocument,
  patch: { readonly id?: string; readonly version?: string; readonly processKind?: string },
): ProductionProfileDocument {
  return {
    ...document,
    id: patch.id ?? document.id,
    version: patch.version ?? document.version,
    processKind: patch.processKind ?? document.processKind,
  };
}

/** Replaces operator-facing metadata; timestamps are preserved. */
export function withMetadata(
  document: ProductionProfileDocument,
  patch: { readonly name?: string; readonly description?: string | null },
): ProductionProfileDocument {
  const metadata: ProfileMetadata = {
    ...document.metadata,
    name: patch.name ?? document.metadata.name,
    description:
      patch.description === undefined ? document.metadata.description : patch.description,
  };
  return { ...document, metadata };
}

export function withOutput(
  document: ProductionProfileDocument,
  patch: { readonly dpi?: number; readonly allowedResolutions?: readonly number[] | null },
): ProductionProfileDocument {
  const output: ProfileOutput = {
    dpi: patch.dpi ?? document.output.dpi,
    allowedResolutions:
      patch.allowedResolutions === undefined
        ? document.output.allowedResolutions
        : patch.allowedResolutions,
  };
  return { ...document, output };
}

export function withConstraints(
  document: ProductionProfileDocument,
  patch: Partial<ProfileConstraints>,
): ProductionProfileDocument {
  const constraints: ProfileConstraints = {
    minimumCellPixels:
      patch.minimumCellPixels === undefined
        ? document.constraints.minimumCellPixels
        : patch.minimumCellPixels,
    minimumInputSamplesPerScreenLine:
      patch.minimumInputSamplesPerScreenLine === undefined
        ? document.constraints.minimumInputSamplesPerScreenLine
        : patch.minimumInputSamplesPerScreenLine,
  };
  return { ...document, constraints };
}

export function withSeparation(
  document: ProductionProfileDocument,
  separation: ProfileSeparation,
): ProductionProfileDocument {
  return { ...document, separation };
}

export type ChannelPatch = Partial<Omit<ProfileChannel, 'id' | 'screening'>> & {
  readonly screening?: Partial<ChannelScreening>;
};

/** Updates one channel by id; an unknown id returns the document unchanged. */
export function withChannel(
  document: ProductionProfileDocument,
  channelId: string,
  patch: ChannelPatch,
): ProductionProfileDocument {
  const index = document.channels.findIndex((channel) => channel.id === channelId);
  if (index === -1) return document;

  const current = document.channels[index];
  if (current === undefined) return document;

  const next: ProfileChannel = {
    ...current,
    ...patch,
    screening: { ...current.screening, ...patch.screening },
  };
  const channels = document.channels.map((channel, position) =>
    position === index ? next : channel,
  );
  return { ...document, channels };
}

export function withChannelAdded(
  document: ProductionProfileDocument,
  channel: ProfileChannel,
): ProductionProfileDocument {
  return { ...document, channels: [...document.channels, channel] };
}

/**
 * Removes one channel. The separation is left untouched on purpose: a channel
 * that a separation still targets becomes a reported diagnostic instead of a
 * silent rewrite of the operator's declaration.
 */
export function withChannelRemoved(
  document: ProductionProfileDocument,
  channelId: string,
): ProductionProfileDocument {
  return {
    ...document,
    channels: document.channels.filter((channel) => channel.id !== channelId),
  };
}

/** First free `ink-<n>` id, so an added channel is unique by construction. */
export function nextChannelId(document: ProductionProfileDocument): string {
  const taken = new Set(document.channels.map((channel) => channel.id));
  let index = document.channels.length + 1;
  while (taken.has(`ink-${index}`)) index += 1;
  return `ink-${index}`;
}

/** Adds a new tone ink with a unique id and a free display name. */
export function withNewChannel(
  document: ProductionProfileDocument,
  overrides: Partial<ProfileChannel> = {},
): { readonly document: ProductionProfileDocument; readonly channel: ProfileChannel } {
  const id = nextChannelId(document);
  const takenInks = new Set(
    document.channels.map((channel) => channel.inkName.trim().toLowerCase()),
  );
  let inkName = `Ink ${document.channels.length + 1}`;
  let suffix = 1;
  while (takenInks.has(inkName.toLowerCase())) {
    suffix += 1;
    inkName = `Ink ${document.channels.length + suffix}`;
  }

  const channel: ProfileChannel = { ...defaultChannel(id, inkName), ...overrides, id };
  return { document: withChannelAdded(document, channel), channel };
}

/** First free `profile-<n>` id, used when the operator asks for a new profile. */
export function nextProfileId(takenIds: readonly string[]): string {
  const taken = new Set(takenIds);
  let index = taken.size + 1;
  while (taken.has(`profile-${index}`)) index += 1;
  return `profile-${index}`;
}
