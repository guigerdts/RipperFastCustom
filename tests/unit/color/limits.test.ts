import { describe, expect, it } from 'vitest';
import {
  computeInkCoverage,
  evaluateInkLimits,
  type InkCoverageReport,
  type InkCoverageSample,
  type InkLimitDeclaration,
  type InkLimitResult,
} from '../../../src/engines/color';

const TOLERANCE = 1e-12;

function sample(
  channelId: string,
  inkName: string,
  kind: 'process' | 'spot',
  coverage: number,
): InkCoverageSample {
  return { channelId, inkName, kind, coverage };
}

const SAMPLE_CHANNELS: readonly InkCoverageSample[] = [
  sample('c', 'cyan', 'process', 0.3),
  sample('m', 'magenta', 'process', 0.3),
  sample('y', 'yellow', 'process', 0.3),
  sample('k', 'black', 'process', 0.3),
];

function coverage(samples: readonly InkCoverageSample[]): InkCoverageReport {
  const result = computeInkCoverage(samples);
  if (result.status !== 'computed') throw new Error('expected a coverage report');
  return result.report;
}

const REPORT = coverage(SAMPLE_CHANNELS);

function evaluate(declaration: InkLimitDeclaration | null): InkLimitResult {
  return evaluateInkLimits(REPORT, declaration);
}

function codes(result: InkLimitResult): string[] {
  return result.issues.map((issue) => issue.code);
}

describe('no declared limits', () => {
  it('completes silently with a null declaration', () => {
    const result = evaluate(null);
    expect(result.status).toBe('completed');
    expect(result.issues).toEqual([]);
    if (result.status === 'rejected') throw new Error('unreachable');
    expect(result.evaluation.channels).toEqual([]);
    expect(result.evaluation.total.max).toBeNull();
    expect(result.evaluation.total.warning).toBeNull();
    expect(result.evaluation.total.exceeded).toBe(false);
  });

  it('completes silently with an empty declaration', () => {
    expect(evaluate({}).status).toBe('completed');
    expect(evaluate({}).issues).toEqual([]);
  });
});

describe('per-channel limits', () => {
  it('passes a value strictly below the limit', () => {
    const result = evaluate({ channelMax: { c: 0.31 } });
    expect(result.status).toBe('completed');
    if (result.status === 'rejected') throw new Error('unreachable');
    expect(result.evaluation.channels).toEqual([
      { channelId: 'c', inkName: 'cyan', coverage: 0.3, limit: 0.31, exceeded: false },
    ]);
  });

  it('passes a value exactly at the limit', () => {
    const result = evaluate({ channelMax: { c: 0.3 } });
    expect(result.status).toBe('completed');
    if (result.status === 'rejected') throw new Error('unreachable');
    expect(result.evaluation.channels[0]?.exceeded).toBe(false);
  });

  it('violates when a declared channel limit is exceeded', () => {
    const result = evaluate({ channelMax: { c: 0.2 } });
    expect(result.status).toBe('violated');
    expect(codes(result)).toEqual(['ink.channel_limit_exceeded']);
    if (result.status === 'rejected') throw new Error('unreachable');
    expect(result.evaluation.channels[0]?.exceeded).toBe(true);
  });

  it('checks several channels independently', () => {
    const result = evaluate({ channelMax: { c: 0.2, k: 0.9 } });
    expect(result.status).toBe('violated');
    expect(codes(result)).toEqual(['ink.channel_limit_exceeded']);
    if (result.status === 'rejected') throw new Error('unreachable');
    expect(result.evaluation.channels.map((channel) => channel.channelId)).toEqual(['c', 'k']);
  });
});

describe('total coverage limits', () => {
  // Every channel is 0.3 across four channels: total is exactly 1.2.
  it('passes a total strictly below the limit', () => {
    expect(evaluate({ totalMax: 1.21 }).status).toBe('completed');
  });

  it('passes a total exactly at the limit', () => {
    const result = evaluate({ totalMax: 1.2 });
    expect(result.status).toBe('completed');
    if (result.status === 'rejected') throw new Error('unreachable');
    expect(result.evaluation.total.exceeded).toBe(false);
  });

  it('violates an exceeded hard total', () => {
    const result = evaluate({ totalMax: 1.1 });
    expect(result.status).toBe('violated');
    expect(codes(result)).toEqual(['ink.total_limit_exceeded']);
    if (result.status === 'rejected') throw new Error('unreachable');
    expect(result.evaluation.total.exceeded).toBe(true);
  });
});

describe('advisory total', () => {
  it('warns without blocking', () => {
    const result = evaluate({ totalWarning: 1.1 });
    expect(result.status).toBe('completed');
    expect(result.issues.map((issue) => issue.severity)).toEqual(['warning']);
    expect(codes(result)).toEqual(['ink.total_warning_exceeded']);
    if (result.status === 'rejected') throw new Error('unreachable');
    expect(result.evaluation.total.warningExceeded).toBe(true);
  });

  it('reports only the hard error when both limits are exceeded', () => {
    const result = evaluate({ totalMax: 1.1, totalWarning: 1.05 });
    expect(codes(result)).toEqual(['ink.total_limit_exceeded']);
  });

  it('does not warn at a value exactly at the advisory limit', () => {
    expect(evaluate({ totalWarning: 1.2 }).issues).toEqual([]);
  });
});

describe('combined declaration', () => {
  it('reports channel and total violations together with stable codes', () => {
    const result = evaluate({ channelMax: { m: 0.1 }, totalMax: 1.0 });
    expect(result.status).toBe('violated');
    expect(codes(result)).toEqual(['ink.channel_limit_exceeded', 'ink.total_limit_exceeded']);
  });

  it('emits diagnostics carrying the offending values', () => {
    const result = evaluate({ channelMax: { c: 0.2 } });
    const issue = result.issues[0];
    expect(issue?.context.channel).toBe('c');
    expect(issue?.context.offendingValue).toEqual({ coverage: 0.3, limit: 0.2 });
  });
});

describe('invalid declarations are rejected before evaluation', () => {
  it('rejects a per-channel limit outside [0, 1]', () => {
    const result = evaluate({ channelMax: { c: 1.5 } });
    expect(result.status).toBe('rejected');
    expect(codes(result)).toEqual(['ink.invalid_limit']);
  });

  it('rejects non-finite limits', () => {
    expect(codes(evaluate({ totalMax: Number.NaN }))).toEqual(['ink.invalid_limit']);
    expect(codes(evaluate({ totalWarning: Number.POSITIVE_INFINITY }))).toEqual([
      'ink.invalid_limit',
    ]);
  });

  it('rejects a negative limit', () => {
    expect(codes(evaluate({ totalMax: -1 }))).toEqual(['ink.invalid_limit']);
  });

  it('rejects a limit for a channel that is not in the report', () => {
    const result = evaluate({ channelMax: { spot: 0.5 } });
    expect(result.status).toBe('rejected');
    expect(codes(result)).toEqual(['ink.unknown_limit_channel']);
  });

  it('rejects a non-object channelMax', () => {
    const result = evaluate({ channelMax: 4 as unknown as Readonly<Record<string, number>> });
    expect(codes(result)).toEqual(['ink.invalid_limit']);
  });

  it('rejects an advisory total above the hard total', () => {
    const result = evaluate({ totalMax: 1, totalWarning: 1.5 });
    expect(result.status).toBe('rejected');
    expect(codes(result)).toEqual(['ink.invalid_limit']);
  });

  it('never produces an evaluation when rejected', () => {
    expect('evaluation' in evaluate({ totalMax: -1 })).toBe(false);
  });
});

describe('purity and determinism', () => {
  it('does not mutate the report and is deterministic', () => {
    const frozen = Object.freeze({
      ...REPORT,
      channels: Object.freeze(REPORT.channels.map((channel) => Object.freeze({ ...channel }))),
    });
    const declaration: InkLimitDeclaration = Object.freeze({ totalMax: 1.1 });
    const first = evaluateInkLimits(frozen, declaration);
    const second = evaluateInkLimits(frozen, declaration);
    expect(first).toEqual(second);
    expect(frozen.totalCoverage).toBeCloseTo(1.2, 12);
    expect(declaration.totalMax).toBe(1.1);
  });

  it('uses a tolerance-free strict comparison at the boundary', () => {
    const exact = evaluate({ totalMax: REPORT.totalCoverage });
    expect(exact.status).toBe('completed');
    expect(Math.abs(REPORT.totalCoverage - 1.2)).toBeLessThanOrEqual(TOLERANCE);
  });
});
