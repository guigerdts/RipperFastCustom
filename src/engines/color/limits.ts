/**
 * Ink limit and total-area-coverage evaluation.
 *
 * The declaration is caller-owned: v1 supplies no universal limits, and a
 * missing declaration or field produces no diagnostic. A declared hard limit
 * that is exceeded is a blocking `error`; an exceeded advisory total is a
 * `warning`. Comparisons are strict, so a value exactly at the limit passes.
 *
 * An invalid declaration is rejected before evaluation. A valid job that
 * exceeds a declared hard limit is `violated`, which is a result about the job,
 * not an input error.
 */

import type { InkCoverageReport } from './contracts/coverage';
import { createIssue, resolveOutcomeStatus, toJsonValue } from './contracts/issue';
import type { Issue } from './contracts/issue';
import type {
  ChannelLimitCheck,
  InkLimitDeclaration,
  InkLimitEvaluation,
  InkLimitResult,
  TotalCoverageCheck,
} from './contracts/limits';
import { asRecord, isFiniteNumber } from './validation';

interface DeclaredLimit {
  readonly channelId: string;
  readonly limit: number;
}

function invalidLimit(parameter: string, message: string, offendingValue: unknown): Issue {
  return createIssue('ink.invalid_limit', message, {
    offendingValue: toJsonValue(offendingValue),
    expected: 'a finite, non-negative coverage limit',
    parameter,
  });
}

function evaluate(
  report: InkCoverageReport,
  channelLimits: readonly DeclaredLimit[],
  max: number | null,
  warning: number | null,
): InkLimitResult {
  const channelById = new Map(report.channels.map((channel) => [channel.channelId, channel]));
  const issues: Issue[] = [];
  const checks: ChannelLimitCheck[] = [];

  for (const { channelId, limit } of channelLimits) {
    const channel = channelById.get(channelId);
    if (channel === undefined) continue;

    const exceeded = channel.coverage > limit;
    checks.push({
      channelId,
      inkName: channel.inkName,
      coverage: channel.coverage,
      limit,
      exceeded,
    });

    if (exceeded) {
      issues.push(
        createIssue('ink.channel_limit_exceeded', 'Channel coverage exceeds its declared limit.', {
          offendingValue: { coverage: channel.coverage, limit },
          expected: `coverage <= ${limit}`,
          channel: channelId,
          parameter: `channelMax.${channelId}`,
          details: { inkName: channel.inkName, coverage: channel.coverage, limit },
        }),
      );
    }
  }

  const coverage = report.totalCoverage;
  const exceeded = max !== null && coverage > max;
  const warningExceeded = warning !== null && coverage > warning && !exceeded;

  if (exceeded && max !== null) {
    issues.push(
      createIssue('ink.total_limit_exceeded', 'Total ink coverage exceeds the declared limit.', {
        offendingValue: { coverage, limit: max },
        expected: `total coverage <= ${max}`,
        parameter: 'totalMax',
        details: {
          coverage,
          limit: max,
          processCoverage: report.processCoverage,
          spotCoverage: report.spotCoverage,
        },
      }),
    );
  } else if (warningExceeded && warning !== null) {
    issues.push(
      createIssue('ink.total_warning_exceeded', 'Total ink coverage exceeds the advisory limit.', {
        offendingValue: { coverage, limit: warning },
        expected: `total coverage <= ${warning}`,
        parameter: 'totalWarning',
        details: {
          coverage,
          limit: warning,
          processCoverage: report.processCoverage,
          spotCoverage: report.spotCoverage,
        },
      }),
    );
  }

  const total: TotalCoverageCheck = { coverage, max, warning, exceeded, warningExceeded };
  const evaluation: InkLimitEvaluation = { channels: checks, total };
  const status = resolveOutcomeStatus(issues) === 'rejected' ? 'violated' : 'completed';

  return { status, evaluation, issues };
}

/**
 * Evaluates a coverage report against an explicit declaration.
 *
 * - `null` / absent declaration: no limits, no diagnostics, `completed`.
 * - invalid declaration: `rejected`, nothing evaluated.
 * - declared hard limit exceeded: `violated`, with an error issue.
 * - only the advisory total exceeded: `completed`, with a warning issue.
 */
export function evaluateInkLimits(
  report: InkCoverageReport,
  declaration: InkLimitDeclaration | null,
): InkLimitResult {
  if (declaration === null || declaration === undefined) {
    return evaluate(report, [], null, null);
  }

  const declared = asRecord(declaration);
  if (declared === undefined) {
    return {
      status: 'rejected',
      issues: [
        invalidLimit('declaration', 'An ink limit declaration must be an object.', declaration),
      ],
    };
  }

  const issues: Issue[] = [];
  const channelLimits: DeclaredLimit[] = [];
  const channelIds = new Set(report.channels.map((channel) => channel.channelId));

  const rawChannelMax = declared.channelMax;
  if (rawChannelMax !== undefined && rawChannelMax !== null) {
    const channelMax = asRecord(rawChannelMax);
    if (channelMax === undefined) {
      issues.push(
        invalidLimit(
          'channelMax',
          'channelMax must be an object of channel limits.',
          rawChannelMax,
        ),
      );
    } else {
      for (const channelId of Object.keys(channelMax).sort()) {
        if (!channelIds.has(channelId)) {
          issues.push(
            createIssue('ink.unknown_limit_channel', 'A limit names an undeclared channel.', {
              offendingValue: channelId,
              expected: 'an id present in the coverage report',
              channel: channelId,
              parameter: `channelMax.${channelId}`,
            }),
          );
          continue;
        }
        const limit = channelMax[channelId];
        if (!isFiniteNumber(limit) || limit < 0 || limit > 1) {
          issues.push(
            invalidLimit(
              `channelMax.${channelId}`,
              'A per-channel limit must be a finite coverage in [0, 1].',
              limit,
            ),
          );
          continue;
        }
        channelLimits.push({ channelId, limit });
      }
    }
  }

  let max: number | null = null;
  const rawTotalMax = declared.totalMax;
  if (rawTotalMax !== undefined && rawTotalMax !== null) {
    if (!isFiniteNumber(rawTotalMax) || rawTotalMax < 0) {
      issues.push(
        invalidLimit(
          'totalMax',
          'totalMax must be a finite, non-negative coverage sum.',
          rawTotalMax,
        ),
      );
    } else {
      max = rawTotalMax;
    }
  }

  let warning: number | null = null;
  const rawTotalWarning = declared.totalWarning;
  if (rawTotalWarning !== undefined && rawTotalWarning !== null) {
    if (!isFiniteNumber(rawTotalWarning) || rawTotalWarning < 0) {
      issues.push(
        invalidLimit(
          'totalWarning',
          'totalWarning must be a finite, non-negative coverage sum.',
          rawTotalWarning,
        ),
      );
    } else {
      warning = rawTotalWarning;
    }
  }

  if (max !== null && warning !== null && warning > max) {
    issues.push(
      invalidLimit(
        'totalWarning',
        'totalWarning must not exceed totalMax, or it can never be reported on its own.',
        { totalWarning: warning, totalMax: max },
      ),
    );
  }

  if (issues.length > 0) return { status: 'rejected', issues };

  return evaluate(report, channelLimits, max, warning);
}
