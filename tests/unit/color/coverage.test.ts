import { describe, expect, it } from 'vitest';
import {
  computeInkCoverage,
  type InkCoverageResult,
  type InkCoverageSample,
} from '../../../src/engines/color';

const TOLERANCE = 1e-12;

function expectClose(actual: number, expected: number): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(TOLERANCE);
}

function sample(
  channelId: string,
  inkName: string,
  kind: 'process' | 'spot',
  coverage: number,
): InkCoverageSample {
  return { channelId, inkName, kind, coverage };
}

function report(result: InkCoverageResult) {
  if (result.status !== 'computed') throw new Error(`expected a computed report`);
  return result.report;
}

function codes(result: InkCoverageResult): string[] {
  return result.issues.map((issue) => issue.code);
}

const CMYK: readonly InkCoverageSample[] = [
  sample('c', 'cyan', 'process', 0.25),
  sample('m', 'magenta', 'process', 0.1),
  sample('y', 'yellow', 'process', 0.05),
  sample('k', 'black', 'process', 0.5),
];

describe('single and multi channel coverage', () => {
  it('reports one process channel with its percentage', () => {
    const result = report(computeInkCoverage([sample('k', 'black', 'process', 0.4)]));
    expect(result.channels).toEqual([
      { channelId: 'k', inkName: 'black', kind: 'process', coverage: 0.4, coveragePercent: 40 },
    ]);
    expect(result.processChannelCount).toBe(1);
    expect(result.spotChannelCount).toBe(0);
    expectClose(result.totalCoverage, 0.4);
    expectClose(result.totalCoveragePercent, 40);
    expectClose(result.processCoverage, 0.4);
    expectClose(result.spotCoverage, 0);
  });

  it('sums four process channels in declaration order', () => {
    const result = report(computeInkCoverage(CMYK));
    expect(result.channels.map((channel) => channel.channelId)).toEqual(['c', 'm', 'y', 'k']);
    expectClose(result.processCoverage, 0.9);
    expectClose(result.totalCoverage, 0.9);
    expectClose(result.totalCoveragePercent, 90);
  });

  it('keeps spot inks separate from process inks', () => {
    const result = report(
      computeInkCoverage([
        ...CMYK,
        sample('s1', 'spot-orange', 'spot', 0.25),
        sample('s2', 'spot-varnish', 'spot', 0.05),
      ]),
    );
    expect(result.processChannelCount).toBe(4);
    expect(result.spotChannelCount).toBe(2);
    expectClose(result.processCoverage, 0.9);
    expectClose(result.spotCoverage, 0.3);
    expectClose(result.totalCoverage, 1.2);
    expectClose(result.totalCoveragePercent, 120);
  });
});

describe('total coverage exceeds 100% when inks overlap', () => {
  it('never caps the total at 1', () => {
    const result = report(
      computeInkCoverage([
        sample('c', 'cyan', 'process', 1),
        sample('m', 'magenta', 'process', 1),
        sample('y', 'yellow', 'process', 1),
        sample('k', 'black', 'process', 1),
      ]),
    );
    expectClose(result.totalCoverage, 4);
    expectClose(result.totalCoveragePercent, 400);
  });

  it('reports an internally consistent total from its own subtotals', () => {
    const result = report(
      computeInkCoverage([sample('k', 'black', 'process', 0.3), sample('s', 'spot', 'spot', 0.7)]),
    );
    expectClose(result.totalCoverage, result.processCoverage + result.spotCoverage);
  });
});

describe('dynamic channel counts', () => {
  it('handles a one-channel job and a twelve-channel job', () => {
    expect(
      report(computeInkCoverage([sample('k', 'black', 'process', 0.1)])).totalCoverage,
    ).toBeCloseTo(0.1, 12);

    const many: InkCoverageSample[] = Array.from({ length: 12 }, (_unused, index) =>
      sample(`ch${index}`, `ink${index}`, 'process', 0.05),
    );
    const result = report(computeInkCoverage(many));
    expect(result.channels).toHaveLength(12);
    expectClose(result.totalCoverage, 0.6);
  });

  it('preserves the declared order regardless of ink kind', () => {
    const result = report(
      computeInkCoverage([
        sample('spot-first', 'spot', 'spot', 0.2),
        sample('process-second', 'process', 'process', 0.3),
      ]),
    );
    expect(result.channels.map((channel) => channel.channelId)).toEqual([
      'spot-first',
      'process-second',
    ]);
  });
});

describe('empty and boundary inputs', () => {
  it('treats an empty job as zero coverage', () => {
    const result = report(computeInkCoverage([]));
    expect(result.channels).toEqual([]);
    expect(result.processChannelCount).toBe(0);
    expect(result.spotChannelCount).toBe(0);
    expect(result.totalCoverage).toBe(0);
    expect(result.totalCoveragePercent).toBe(0);
  });

  it('accepts exact 0 and exact 1', () => {
    const result = report(
      computeInkCoverage([sample('a', 'ink-a', 'process', 0), sample('b', 'ink-b', 'process', 1)]),
    );
    expectClose(result.totalCoverage, 1);
  });

  it('never rounds a sample value', () => {
    const result = report(computeInkCoverage([sample('k', 'black', 'process', 1 / 3)]));
    expect(result.channels[0]?.coverage).toBe(1 / 3);
  });
});

describe('invalid input is rejected', () => {
  it('rejects a non-array payload', () => {
    const result = computeInkCoverage('nope' as unknown as readonly InkCoverageSample[]);
    expect(result.status).toBe('rejected');
    expect(codes(result)).toEqual(['coverage.invalid_input']);
  });

  it('rejects a non-object sample', () => {
    expect(codes(computeInkCoverage([42 as unknown as InkCoverageSample]))).toEqual([
      'coverage.invalid_channel',
    ]);
  });

  it('rejects out-of-range and non-finite coverage', () => {
    expect(codes(computeInkCoverage([sample('k', 'black', 'process', 1.5)]))).toEqual([
      'coverage.channel_out_of_range',
    ]);
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(codes(computeInkCoverage([sample('k', 'black', 'process', value)]))).toEqual([
        'coverage.invalid_channel',
      ]);
    }
  });

  it('rejects blank ids, blank ink names and unknown kinds', () => {
    expect(codes(computeInkCoverage([sample('  ', 'black', 'process', 0.1)]))).toEqual([
      'coverage.invalid_channel',
    ]);
    expect(codes(computeInkCoverage([sample('k', ' ', 'process', 0.1)]))).toEqual([
      'coverage.invalid_channel',
    ]);
    expect(codes(computeInkCoverage([sample('k', 'black', 'metallic' as 'process', 0.1)]))).toEqual(
      ['coverage.invalid_channel'],
    );
  });

  it('reports every failing field of one sample, not just the first', () => {
    const result = computeInkCoverage([sample('', '', 'nope' as 'process', 2)]);
    expect(result.status).toBe('rejected');
    expect(codes(result)).toHaveLength(4);
  });

  it('rejects duplicate channel ids', () => {
    const result = computeInkCoverage([
      sample('k', 'black', 'process', 0.1),
      sample('k', 'black-2', 'process', 0.2),
    ]);
    expect(codes(result)).toEqual(['coverage.duplicate_channel']);
  });

  it('produces no report when rejected', () => {
    const result = computeInkCoverage([sample('k', 'black', 'process', -0.1)]);
    expect('report' in result).toBe(false);
  });
});

describe('purity', () => {
  it('does not mutate a frozen input array and is deterministic', () => {
    const samples = Object.freeze(CMYK.map((entry) => Object.freeze({ ...entry })));
    const first = computeInkCoverage(samples);
    const second = computeInkCoverage(samples);
    expect(first).toEqual(second);
    expect(samples.map((entry) => entry.coverage)).toEqual([0.25, 0.1, 0.05, 0.5]);
  });
});
