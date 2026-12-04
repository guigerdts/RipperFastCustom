/** Screening configuration and diagnostics. */
import {
  createSharedIssue,
  toJsonValue,
  type IssueDefinition,
  type SharedIssue,
  type SharedIssueContext,
} from '../_shared/diagnostics/issue';
import { asRecord, isFiniteNumber } from '../_shared/numeric/guards';
import type { PreviewSettings } from '../halftone/contracts/request';
import type { DotShape } from '../halftone/contracts/screening';
import type { ReproductionLimits, ToneReproductionCurve } from '../halftone/contracts/tonal';

export const SCREENING_STAGE_VERSION = 1;

export interface ScreeningChannelParams {
  readonly channelId: string;
  /** Only AM exists. Any `fm` declaration is rejected, never silently downgraded. */
  readonly method: 'am';
  readonly lpi: number;
  readonly angle: number;
  readonly dotShape: DotShape;
  /** Existing curve supplied by the caller; never authored by this engine. */
  readonly trc: ToneReproductionCurve | null;
  /** Existing reproduction limits supplied by the caller. */
  readonly limits: ReproductionLimits | null;
}

export interface ScreeningParams {
  readonly profileId: string;
  readonly profileVersion: string;
  readonly processKind: string;
  /** Output resolution in dots per inch. */
  readonly dpi: number;
  /** Input resolution in pixels per inch. */
  readonly ppi: number;
  readonly channels: readonly ScreeningChannelParams[];
  /** Existing halftone preview settings; null means a full production raster. */
  readonly preview: PreviewSettings | null;
}

export const SCREENING_ISSUE_REGISTRY = {
  'screening.invalid_params': { severity: 'error', scope: 'screening' },
  'screening.invalid_separation': { severity: 'error', scope: 'screening' },
  'screening.channel_mismatch': { severity: 'error', scope: 'screening' },
  'screening.limit_exceeded': { severity: 'error', scope: 'screening' },
  'screening.fm_unsupported': { severity: 'error', scope: 'screening' },
  'screening.screening_failed': { severity: 'error', scope: 'screening' },
  'screening.cancelled': { severity: 'info', scope: 'screening' },
} as const satisfies Record<string, IssueDefinition>;

export type ScreeningIssueCode = keyof typeof SCREENING_ISSUE_REGISTRY;
export type ScreeningIssueContext = SharedIssueContext & { readonly operation?: string };

export interface ScreeningIssue extends SharedIssue {
  readonly code: ScreeningIssueCode;
  readonly context: ScreeningIssueContext;
}

export function screeningIssue(
  code: ScreeningIssueCode,
  message: string,
  context: ScreeningIssueContext = {},
): ScreeningIssue {
  const created = createSharedIssue(
    SCREENING_ISSUE_REGISTRY,
    code,
    message,
    context,
  ) as ScreeningIssue;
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

export type ParsedScreening =
  { ok: true; value: ScreeningParams } | { ok: false; issues: readonly ScreeningIssue[] };

function invalid(
  message: string,
  operation: string,
  code: ScreeningIssueCode = 'screening.invalid_params',
): ScreeningIssue {
  return screeningIssue(code, message, { operation });
}

function parseTrc(value: unknown): ToneReproductionCurve | null | ScreeningIssue {
  if (value === undefined || value === null) return null;
  const record = asRecord(value);
  if (record === undefined || !Array.isArray(record.points) || record.interpolation !== 'linear') {
    return invalid('TRC must be an existing linear curve or null.', 'trc');
  }
  for (const raw of record.points) {
    const point = asRecord(raw);
    if (
      point === undefined ||
      !isFiniteNumber(point.input) ||
      !isFiniteNumber(point.output) ||
      point.input < 0 ||
      point.input > 1 ||
      point.output < 0 ||
      point.output > 1
    ) {
      return invalid('TRC points must be finite pairs in [0,1].', 'trc');
    }
  }
  return value as ToneReproductionCurve;
}

function parseLimits(value: unknown): ReproductionLimits | null | ScreeningIssue {
  if (value === undefined || value === null) return null;
  const record = asRecord(value);
  if (
    record === undefined ||
    !isFiniteNumber(record.a_wf) ||
    !isFiniteNumber(record.a_vf) ||
    record.a_wf < 0 ||
    record.a_vf > 1 ||
    record.a_wf >= record.a_vf
  ) {
    return invalid('Reproduction limits must satisfy 0 <= a_wf < a_vf <= 1.', 'limits');
  }
  return value as ReproductionLimits;
}

/** Validates only declarations; no curve, angle or profile value is invented. */
export function parseScreeningParams(value: unknown): ParsedScreening {
  const record = asRecord(value);
  if (record === undefined)
    return { ok: false, issues: [invalid('Screening params must be an object.', 'screening')] };
  const issues: ScreeningIssue[] = [];

  if (typeof record.profileId !== 'string' || record.profileId.trim().length === 0) {
    issues.push(invalid('profileId must be a non-empty string.', 'profile'));
  }
  if (typeof record.profileVersion !== 'string' || record.profileVersion.trim().length === 0) {
    issues.push(invalid('profileVersion must be a non-empty string.', 'profile'));
  }
  if (typeof record.processKind !== 'string' || record.processKind.trim().length === 0) {
    issues.push(invalid('processKind must be a non-empty string.', 'profile'));
  }
  if (!isFiniteNumber(record.dpi) || record.dpi <= 0)
    issues.push(invalid('dpi must be finite and positive.', 'dpi'));
  if (!isFiniteNumber(record.ppi) || record.ppi <= 0)
    issues.push(invalid('ppi must be finite and positive.', 'ppi'));

  const channels: ScreeningChannelParams[] = [];
  if (!Array.isArray(record.channels) || record.channels.length === 0) {
    issues.push(invalid('At least one screening channel is required.', 'channels'));
  } else {
    const ids = new Set<string>();
    for (const raw of record.channels) {
      const channel = asRecord(raw);
      if (
        channel === undefined ||
        typeof channel.channelId !== 'string' ||
        channel.channelId.trim().length === 0
      ) {
        issues.push(invalid('Each channel needs a non-empty channelId.', 'channel'));
        continue;
      }
      if (ids.has(channel.channelId))
        issues.push(invalid('Channel ids must be unique.', 'channel'));
      ids.add(channel.channelId);

      if (channel.method === 'fm') {
        issues.push(
          screeningIssue(
            'screening.fm_unsupported',
            'FM screening has no real support in v0.12.0.',
            {
              operation: 'channel',
              offendingValue: toJsonValue('fm'),
              parameter: `channels.${channel.channelId}.method`,
            },
          ),
        );
        continue;
      }
      if (channel.method !== 'am') {
        issues.push(invalid('Screening method must be am.', 'channel'));
        continue;
      }
      if (!isFiniteNumber(channel.lpi) || channel.lpi <= 0)
        issues.push(invalid('lpi must be finite and positive.', 'channel'));
      if (!isFiniteNumber(channel.angle)) issues.push(invalid('angle must be finite.', 'channel'));
      if (
        channel.dotShape !== 'round' &&
        channel.dotShape !== 'elliptical' &&
        channel.dotShape !== 'square'
      ) {
        issues.push(invalid('dotShape must be round, elliptical or square.', 'channel'));
      }

      const trc = parseTrc(channel.trc);
      if (trc instanceof Object && 'code' in trc && 'message' in trc)
        issues.push(trc as ScreeningIssue);
      const limits = parseLimits(channel.limits);
      if (limits instanceof Object && 'code' in limits && 'message' in limits)
        issues.push(limits as ScreeningIssue);

      if (
        isFiniteNumber(channel.lpi) &&
        channel.lpi > 0 &&
        isFiniteNumber(channel.angle) &&
        (channel.dotShape === 'round' ||
          channel.dotShape === 'elliptical' ||
          channel.dotShape === 'square') &&
        !(trc instanceof Object && 'code' in trc) &&
        !(limits instanceof Object && 'code' in limits)
      ) {
        channels.push({
          channelId: channel.channelId,
          method: 'am',
          lpi: channel.lpi,
          angle: channel.angle,
          dotShape: channel.dotShape,
          trc: (trc as ToneReproductionCurve | null) ?? null,
          limits: (limits as ReproductionLimits | null) ?? null,
        });
      }
    }
  }

  let preview: PreviewSettings | null = null;
  if (record.preview !== undefined && record.preview !== null) {
    const raw = asRecord(record.preview);
    if (
      raw !== undefined &&
      raw.mode === 'divisor' &&
      isFiniteNumber(raw.divisor) &&
      Number.isInteger(raw.divisor) &&
      raw.divisor >= 2
    ) {
      preview = { mode: 'divisor', divisor: raw.divisor };
    } else if (
      raw !== undefined &&
      raw.mode === 'target-dpi' &&
      isFiniteNumber(raw.dpi) &&
      raw.dpi > 0 &&
      isFiniteNumber(record.dpi) &&
      raw.dpi < record.dpi
    ) {
      preview = { mode: 'target-dpi', dpi: raw.dpi };
    } else {
      issues.push(
        invalid(
          'Preview must be null, an integer divisor >= 2 or a target DPI below production.',
          'preview',
        ),
      );
    }
  }

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: {
      profileId: record.profileId as string,
      profileVersion: record.profileVersion as string,
      processKind: record.processKind as string,
      dpi: record.dpi as number,
      ppi: record.ppi as number,
      channels,
      preview,
    },
  };
}
