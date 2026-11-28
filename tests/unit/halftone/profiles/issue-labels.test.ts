import { describe, expect, it } from 'vitest';
import { en } from '../../../../src/i18n/en';
import { es } from '../../../../src/i18n/es';
import {
  ISSUE_MESSAGE_KEYS,
  SEVERITY_KEYS,
  issueFieldId,
  issueMessageKey,
  severityKey,
} from '../../../../src/modules/halftone-studio/profiles/issue-labels';
import { PROFILE_ISSUE_REGISTRY } from '../../../../src/modules/halftone-studio/profiles/diagnostics';

const CODES = Object.keys(PROFILE_ISSUE_REGISTRY) as (keyof typeof PROFILE_ISSUE_REGISTRY)[];

describe('diagnostic localisation', () => {
  it('covers exactly the registered codes', () => {
    expect(Object.keys(ISSUE_MESSAGE_KEYS).sort()).toEqual([...CODES].sort());
  });

  it('has a non-empty message in both dictionaries for every code', () => {
    for (const code of CODES) {
      const key = issueMessageKey(code);
      expect(es[key].trim().length, `${code} es`).toBeGreaterThan(0);
      expect(en[key].trim().length, `${code} en`).toBeGreaterThan(0);
    }
  });

  it('maps every severity to a non-empty label in both dictionaries', () => {
    for (const severity of ['error', 'warning', 'info'] as const) {
      const key = severityKey(severity);
      expect(es[key]).toBeTruthy();
      expect(en[key]).toBeTruthy();
    }
    expect(SEVERITY_KEYS.error).toBe('halftone.severity.error');
  });
});

describe('diagnostic field focus', () => {
  it('maps document paths to editable field ids', () => {
    expect(issueFieldId('metadata.name')).toBe('profile-name');
    expect(issueFieldId('output.dpi')).toBe('profile-dpi');
    expect(issueFieldId('constraints.minimumCellPixels')).toBe('profile-minimum-cell-pixels');
    expect(issueFieldId('separation.matrix')).toBe('profile-matrix');
    expect(issueFieldId('channels[2].inkName')).toBe('channel-2-inkName');
    expect(issueFieldId('channels[0].screening.lpi')).toBe('channel-0-screening-lpi');
  });

  it('returns null for a path with no editable field', () => {
    expect(issueFieldId('channels[1].id')).toBeNull();
    expect(issueFieldId('$')).toBeNull();
  });
});
