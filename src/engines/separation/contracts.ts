/** Separation configuration, channel descriptors and diagnostics. */
import {
  createSharedIssue,
  toJsonValue,
  type IssueDefinition,
  type SharedIssue,
  type SharedIssueContext,
} from '../_shared/diagnostics/issue';
import { asRecord, isFiniteNumber } from '../_shared/numeric/guards';
import type { InkKind } from '../color/contracts/coverage';
import type { InkLimitDeclaration } from '../color/contracts/limits';

export const SEPARATION_ENGINE_VERSION = '1';
export const SEPARATION_STAGE_VERSION = 1;

/** Bounded channel count, mirroring the raster surface channel guard. */
export const MAX_SEPARATION_CHANNELS = 8;

export type PlaneFormat = 'u8' | 'u16' | 'f32';
export type CmykInk = 'c' | 'm' | 'y' | 'k';
export type RgbChannel = 'r' | 'g' | 'b';

export type ChannelSource =
  | { readonly kind: 'cmyk'; readonly ink: CmykInk }
  | { readonly kind: 'rgb'; readonly channel: RgbChannel }
  | { readonly kind: 'flat'; readonly coverage: number };

export interface InkChannelDescriptor {
  readonly id: string;
  readonly inkName: string;
  readonly kind: InkKind;
  readonly source: ChannelSource;
}

/** A caller-resolved profile. The engine never invents or persists one. */
export interface SeparationProfile {
  readonly id: string;
  readonly version: number;
  readonly useProfileChannels: true;
  readonly channels: readonly InkChannelDescriptor[];
}

export interface WhiteInkParams {
  readonly enabled: boolean;
  readonly source: 'coverage' | 'alpha-derived';
  readonly sourceChannelId?: string;
  readonly coverageFloor: number;
}

export interface UnderbaseParams {
  readonly enabled: boolean;
  readonly mode: 'choke' | 'none';
  readonly chokePx: number;
}

export interface KnockoutParams {
  readonly enabled: boolean;
}

export interface TrappingParams {
  readonly channelId: string;
  readonly operation: 'expand' | 'choke';
  readonly inkSide: 'left' | 'right';
  readonly distancePx: number;
}

export interface SeparationParams {
  readonly profile: SeparationProfile;
  readonly whiteInk: WhiteInkParams | null;
  readonly underbase: UnderbaseParams | null;
  readonly knockout: KnockoutParams | null;
  /** Only `null` is implemented in v0.12.0; TRC curves are not persistable. */
  readonly trc: null;
  readonly limits: InkLimitDeclaration | null;
  readonly trapping: TrappingParams | null;
  readonly planeFormat: PlaneFormat;
}

export interface SeparatedPlane {
  readonly id: string;
  readonly inkName: string;
  readonly kind: InkKind;
  readonly width: number;
  readonly height: number;
  readonly format: PlaneFormat;
  readonly data: Uint8Array | Uint16Array | Float32Array;
}

export interface TrapRecord {
  readonly channelId: string;
  readonly operation: 'expand' | 'choke';
  readonly inkSide: 'left' | 'right';
  readonly distancePx: number;
  readonly signedDistance: number;
  readonly displacement: { readonly x: number; readonly y: number };
}

export interface SeparationTransform {
  readonly id: string;
  readonly version: string;
  readonly colorimetry: 'none' | 'device-approximation' | 'colorimetric';
  readonly icc: false;
}

export const SEPARATION_ISSUE_REGISTRY = {
  'separation.invalid_params': { severity: 'error', scope: 'separation' },
  'separation.invalid_surface': { severity: 'error', scope: 'separation' },
  'separation.limit_exceeded': { severity: 'error', scope: 'separation' },
  'separation.profile_unresolved': { severity: 'error', scope: 'separation' },
  'separation.channel_count': { severity: 'error', scope: 'separation' },
  'separation.not_implemented': { severity: 'error', scope: 'separation' },
  'separation.ink_limit': { severity: 'error', scope: 'separation' },
  'separation.cancelled': { severity: 'info', scope: 'separation' },
} as const satisfies Record<string, IssueDefinition>;

export type SeparationIssueCode = keyof typeof SEPARATION_ISSUE_REGISTRY;
export type SeparationIssueContext = SharedIssueContext & { readonly operation?: string };

export interface SeparationIssue extends SharedIssue {
  readonly code: SeparationIssueCode;
  readonly context: SeparationIssueContext;
}

export function separationIssue(
  code: SeparationIssueCode,
  message: string,
  context: SeparationIssueContext = {},
): SeparationIssue {
  const created = createSharedIssue(
    SEPARATION_ISSUE_REGISTRY,
    code,
    message,
    context,
  ) as SeparationIssue;
  const operation = context.operation;
  if (operation === undefined) return created;
  return {
    ...created,
    context: {
      ...created.context,
      operation,
      details: { ...(created.context.details ?? {}), operation },
    },
  };
}

export type ParsedSeparation =
  { ok: true; value: SeparationParams } | { ok: false; issues: readonly SeparationIssue[] };

function invalid(
  message: string,
  operation: string,
  code: SeparationIssueCode = 'separation.invalid_params',
): SeparationIssue {
  return separationIssue(code, message, { operation });
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function parseSource(value: unknown): ChannelSource | null {
  const record = asRecord(value);
  if (record === undefined) return null;
  if (
    record.kind === 'cmyk' &&
    (record.ink === 'c' || record.ink === 'm' || record.ink === 'y' || record.ink === 'k')
  ) {
    return { kind: 'cmyk', ink: record.ink };
  }
  if (
    record.kind === 'rgb' &&
    (record.channel === 'r' || record.channel === 'g' || record.channel === 'b')
  ) {
    return { kind: 'rgb', channel: record.channel };
  }
  if (
    record.kind === 'flat' &&
    isFiniteNumber(record.coverage) &&
    record.coverage >= 0 &&
    record.coverage <= 1
  ) {
    return { kind: 'flat', coverage: record.coverage };
  }
  return null;
}

/** Validates every declaration explicitly. Nothing is inferred, defaulted or invented. */
export function parseSeparationParams(value: unknown): ParsedSeparation {
  const record = asRecord(value);
  if (record === undefined)
    return { ok: false, issues: [invalid('Separation params must be an object.', 'separation')] };
  const issues: SeparationIssue[] = [];

  const profile = asRecord(record.profile);
  if (profile === undefined || !nonEmpty(profile.id)) {
    issues.push(
      invalid(
        'A resolved profile with a non-empty id is required.',
        'profile',
        'separation.profile_unresolved',
      ),
    );
  } else if (profile.useProfileChannels !== true) {
    issues.push(
      invalid('useProfileChannels must be true in v1.', 'profile', 'separation.profile_unresolved'),
    );
  } else if (
    !isFiniteNumber(profile.version) ||
    !Number.isSafeInteger(profile.version) ||
    profile.version < 1
  ) {
    issues.push(
      invalid(
        'Profile version must be a positive integer.',
        'profile',
        'separation.profile_unresolved',
      ),
    );
  } else if (!Array.isArray(profile.channels)) {
    issues.push(invalid('A profile needs an explicit channel list.', 'channels'));
  } else if (profile.channels.length < 1 || profile.channels.length > MAX_SEPARATION_CHANNELS) {
    issues.push(
      invalid(
        `Channel count must be in [1, ${MAX_SEPARATION_CHANNELS}].`,
        'channels',
        'separation.channel_count',
      ),
    );
  } else {
    const ids = new Set<string>();
    for (const raw of profile.channels) {
      const channel = asRecord(raw);
      const source = parseSource(channel?.source);
      if (channel === undefined || !nonEmpty(channel.id) || !nonEmpty(channel.inkName)) {
        issues.push(invalid('Each channel needs an id and an ink name.', 'channels'));
      } else if (channel.kind !== 'process' && channel.kind !== 'spot') {
        issues.push(invalid('Channel kind must be process or spot.', 'channels'));
      } else if (source === null) {
        issues.push(
          separationIssue('separation.not_implemented', 'Channel source is unsupported.', {
            operation: 'channels',
            offendingValue: toJsonValue(channel.source),
          }),
        );
      } else if (ids.has(channel.id)) {
        issues.push(invalid('Channel ids must be unique.', 'channels'));
      } else {
        ids.add(channel.id);
      }
    }
  }

  if (record.whiteInk !== undefined && record.whiteInk !== null) {
    const white = asRecord(record.whiteInk);
    if (
      white === undefined ||
      typeof white.enabled !== 'boolean' ||
      (white.source !== 'coverage' && white.source !== 'alpha-derived') ||
      (white.source === 'coverage' && !nonEmpty(white.sourceChannelId)) ||
      !isFiniteNumber(white.coverageFloor) ||
      white.coverageFloor < 0 ||
      white.coverageFloor > 1
    ) {
      issues.push(invalid('Invalid white ink declaration.', 'whiteInk'));
    }
  }

  if (record.underbase !== undefined && record.underbase !== null) {
    const underbase = asRecord(record.underbase);
    if (
      underbase === undefined ||
      typeof underbase.enabled !== 'boolean' ||
      (underbase.mode !== 'choke' && underbase.mode !== 'none') ||
      !isFiniteNumber(underbase.chokePx) ||
      !Number.isSafeInteger(underbase.chokePx) ||
      underbase.chokePx < 0
    ) {
      issues.push(invalid('Invalid underbase declaration.', 'underbase'));
    } else if (underbase.enabled === true && asRecord(record.whiteInk)?.enabled !== true) {
      issues.push(invalid('Underbase requires an enabled white ink channel.', 'underbase'));
    }
  }

  if (record.knockout !== undefined && record.knockout !== null) {
    const knockout = asRecord(record.knockout);
    if (knockout === undefined || typeof knockout.enabled !== 'boolean') {
      issues.push(invalid('Invalid knockout declaration.', 'knockout'));
    }
  }

  if (record.trc !== undefined && record.trc !== null) {
    issues.push(
      separationIssue(
        'separation.not_implemented',
        'TRC curves are not implemented or persistable in v0.12.0.',
        {
          operation: 'trc',
        },
      ),
    );
  }

  if (
    record.limits !== undefined &&
    record.limits !== null &&
    asRecord(record.limits) === undefined
  ) {
    issues.push(invalid('Ink limits must be an object.', 'limits'));
  }

  if (record.trapping !== undefined && record.trapping !== null) {
    const trapping = asRecord(record.trapping);
    if (
      trapping === undefined ||
      !nonEmpty(trapping.channelId) ||
      (trapping.operation !== 'expand' && trapping.operation !== 'choke') ||
      (trapping.inkSide !== 'left' && trapping.inkSide !== 'right') ||
      !isFiniteNumber(trapping.distancePx) ||
      trapping.distancePx < 0
    ) {
      issues.push(invalid('Invalid trapping declaration.', 'trapping'));
    }
  }

  if (record.planeFormat !== 'u8' && record.planeFormat !== 'u16' && record.planeFormat !== 'f32') {
    issues.push(invalid('planeFormat must be u8, u16 or f32.', 'planeFormat'));
  }

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: {
      profile: profile as unknown as SeparationProfile,
      whiteInk: (record.whiteInk ?? null) as WhiteInkParams | null,
      underbase: (record.underbase ?? null) as UnderbaseParams | null,
      knockout: (record.knockout ?? null) as KnockoutParams | null,
      trc: null,
      limits: (record.limits ?? null) as InkLimitDeclaration | null,
      trapping: (record.trapping ?? null) as TrappingParams | null,
      planeFormat: record.planeFormat as PlaneFormat,
    },
  };
}
