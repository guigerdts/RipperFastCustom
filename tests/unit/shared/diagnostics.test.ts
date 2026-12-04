import { describe, expect, it } from 'vitest';
import {
  createSharedIssue,
  resolveOutcomeStatus,
  toJsonValue,
  type IssueDefinition,
  type JsonValue,
} from '../../../src/engines/_shared/diagnostics/issue';

const REGISTRY = {
  'raster.invalid': { severity: 'error', scope: 'raster' },
  'raster.warning': { severity: 'warning', scope: 'raster' },
} as const satisfies Record<string, IssueDefinition>;

describe('shared diagnostics primitives', () => {
  it('normalises non-finite numbers and exotic values into JSON-safe text', () => {
    expect(toJsonValue(Number.NaN)).toBe('NaN');
    expect(toJsonValue(Number.POSITIVE_INFINITY)).toBe('Infinity');
    expect(toJsonValue(BigInt(2))).toBe('2');
    expect(toJsonValue(undefined)).toBe(null);
    expect(toJsonValue([1, null, { a: false }])).toEqual([1, null, { a: false }]);
  });

  it('builds an issue from a caller-owned registry without importing engine codes', () => {
    // Deliberately feed a non-JSON value through the public factory to prove
    // that context normalisation happens there, not at the call site.
    const nonJsonDetails = { got: BigInt(1) } as unknown as Record<string, JsonValue>;
    const issue = createSharedIssue(REGISTRY, 'raster.invalid', 'Bad surface', {
      offendingValue: Number.NaN,
      expected: 'a finite number',
      parameter: 'width',
      details: nonJsonDetails,
    });

    expect(issue).toEqual({
      code: 'raster.invalid',
      severity: 'error',
      scope: 'raster',
      message: 'Bad surface',
      context: {
        offendingValue: 'NaN',
        expected: 'a finite number',
        parameter: 'width',
        details: { got: '1' },
      },
    });
  });

  it('refuses an unregistered code from the caller-owned registry', () => {
    expect(() =>
      createSharedIssue(REGISTRY, 'color.unknown' as keyof typeof REGISTRY, 'No'),
    ).toThrow(/Unregistered issue code/);
  });

  it('keeps engine scope and severity semantics in the registry', () => {
    const issue = createSharedIssue(REGISTRY, 'raster.warning', 'Careful');

    expect(issue.severity).toBe('warning');
    expect(issue.scope).toBe('raster');
  });

  it('resolves outcome status from severity only', () => {
    expect(resolveOutcomeStatus([{ severity: 'info' }, { severity: 'warning' }])).toBe('completed');
    expect(resolveOutcomeStatus([{ severity: 'warning' }, { severity: 'error' }])).toBe('rejected');
    expect(resolveOutcomeStatus([])).toBe('completed');
  });
});
