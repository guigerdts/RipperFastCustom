/**
 * Ink coverage computation.
 *
 * Coverage is summed per channel and grouped by ink kind. Nothing is capped:
 * total coverage is the sum over every ink and may exceed 1 because inks
 * overlap. An empty job is a valid degenerate input and yields zero totals;
 * the caller decides whether a job with no inks is meaningful.
 *
 * Duplicate channel ids are rejected because a report keyed by channel would
 * otherwise silently merge two declared channels into one.
 */

import { INK_KINDS } from './contracts/coverage';
import type {
  ChannelCoverage,
  InkCoverageReport,
  InkCoverageResult,
  InkCoverageSample,
  InkKind,
} from './contracts/coverage';
import { createIssue, toJsonValue } from './contracts/issue';
import type { Issue } from './contracts/issue';
import { asRecord, isFiniteNumber, isNonEmptyString, isNormalizedValue } from './validation';

function isInkKind(value: unknown): value is InkKind {
  return typeof value === 'string' && (INK_KINDS as readonly string[]).includes(value);
}

type ParsedSample =
  | { readonly ok: true; readonly channel: ChannelCoverage }
  | { readonly ok: false; readonly issues: readonly Issue[] };

/**
 * Validates one sample and returns the parsed channel only when every field is
 * valid. Every failing field is reported, not just the first one.
 */
function parseSample(sample: unknown): ParsedSample {
  const record = asRecord(sample);
  if (record === undefined) {
    return {
      ok: false,
      issues: [
        createIssue('coverage.invalid_channel', 'An ink coverage sample must be an object.', {
          offendingValue: toJsonValue(sample),
          expected: 'a channel object',
        }),
      ],
    };
  }

  const { channelId, inkName, kind, coverage } = record;
  const issues: Issue[] = [];

  if (!isNonEmptyString(channelId)) {
    issues.push(
      createIssue('coverage.invalid_channel', 'A coverage sample needs a non-empty channel id.', {
        offendingValue: toJsonValue(channelId),
        expected: 'a non-empty channel id',
        parameter: 'channelId',
      }),
    );
  }
  if (!isNonEmptyString(inkName)) {
    issues.push(
      createIssue('coverage.invalid_channel', 'A coverage sample needs a non-empty ink name.', {
        offendingValue: toJsonValue(inkName),
        expected: 'a non-empty ink name',
        channel: isNonEmptyString(channelId) ? channelId : undefined,
        parameter: 'inkName',
      }),
    );
  }
  if (!isInkKind(kind)) {
    issues.push(
      createIssue('coverage.invalid_channel', 'An ink kind must be "process" or "spot".', {
        offendingValue: toJsonValue(kind),
        expected: INK_KINDS.join(' | '),
        channel: isNonEmptyString(channelId) ? channelId : undefined,
        parameter: 'kind',
      }),
    );
  }
  if (!isFiniteNumber(coverage)) {
    issues.push(
      createIssue('coverage.invalid_channel', 'Coverage must be a finite number.', {
        offendingValue: toJsonValue(coverage),
        expected: 'a finite number in [0, 1]',
        channel: isNonEmptyString(channelId) ? channelId : undefined,
        parameter: 'coverage',
      }),
    );
  } else if (!isNormalizedValue(coverage)) {
    issues.push(
      createIssue('coverage.channel_out_of_range', 'Coverage is outside [0, 1].', {
        offendingValue: coverage,
        expected: 'a finite number in [0, 1]',
        channel: isNonEmptyString(channelId) ? channelId : undefined,
        parameter: 'coverage',
      }),
    );
  }

  if (issues.length > 0) return { ok: false, issues };

  if (
    !isNonEmptyString(channelId) ||
    !isNonEmptyString(inkName) ||
    !isInkKind(kind) ||
    !isNormalizedValue(coverage)
  ) {
    return {
      ok: false,
      issues: [
        createIssue('coverage.invalid_channel', 'The channel could not be read.', {
          offendingValue: toJsonValue(sample),
          expected: 'a valid channel',
        }),
      ],
    };
  }

  return {
    ok: true,
    channel: {
      channelId,
      inkName,
      kind,
      coverage,
      coveragePercent: coverage * 100,
    },
  };
}

/** Channel ids that appear more than once, in first-duplicate order. */
function duplicateChannelIds(samples: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const sample of samples) {
    const channelId = asRecord(sample)?.channelId;
    if (!isNonEmptyString(channelId)) continue;
    if (seen.has(channelId)) duplicates.add(channelId);
    else seen.add(channelId);
  }

  return [...duplicates];
}

/**
 * Computes per-channel and aggregate coverage. The report preserves the input
 * channel order; totals are accumulated by kind and the reported total is the
 * sum of those subtotals, so the report is internally consistent.
 */
export function computeInkCoverage(samples: readonly InkCoverageSample[]): InkCoverageResult {
  if (!Array.isArray(samples)) {
    return {
      status: 'rejected',
      issues: [
        createIssue('coverage.invalid_input', 'Ink coverage input must be an array of samples.', {
          offendingValue: toJsonValue(samples),
          expected: 'an array of channel coverage samples',
        }),
      ],
    };
  }

  const issues: Issue[] = [];
  const channels: ChannelCoverage[] = [];
  let processChannelCount = 0;
  let spotChannelCount = 0;
  let processCoverage = 0;
  let spotCoverage = 0;

  for (const sample of samples) {
    const parsed = parseSample(sample);
    if (!parsed.ok) {
      issues.push(...parsed.issues);
      continue;
    }

    const channel = parsed.channel;
    channels.push(channel);
    if (channel.kind === 'process') {
      processChannelCount += 1;
      processCoverage += channel.coverage;
    } else {
      spotChannelCount += 1;
      spotCoverage += channel.coverage;
    }
  }

  for (const channelId of duplicateChannelIds(samples)) {
    issues.push(
      createIssue('coverage.duplicate_channel', 'A channel id appears more than once.', {
        offendingValue: channelId,
        expected: 'unique channel ids',
        channel: channelId,
      }),
    );
  }

  if (issues.length > 0) return { status: 'rejected', issues };

  const totalCoverage = processCoverage + spotCoverage;
  const report: InkCoverageReport = {
    channels,
    processChannelCount,
    spotChannelCount,
    totalCoverage,
    totalCoveragePercent: totalCoverage * 100,
    processCoverage,
    processCoveragePercent: processCoverage * 100,
    spotCoverage,
    spotCoveragePercent: spotCoverage * 100,
  };

  return { status: 'computed', report, issues: [] };
}
