import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as color from '../../../src/engines/color';
import {
  COLOR_ENGINE_VERSION,
  COLOR_SPACES,
  COLOR_TRANSFORM_IDS,
  ISSUE_REGISTRY,
  ISSUE_SCOPES,
  INK_KINDS,
  SRGB_DECODE_TRANSFORM,
  SRGB_ENCODE_TRANSFORM,
  TRAP_OPERATIONS,
  TRAP_SIDES,
  createIssue,
  resolveOutcomeStatus,
  type IssueCode,
} from '../../../src/engines/color';

const ENGINE_DIR = path.resolve(process.cwd(), 'src/engines/color');

describe('issue registry', () => {
  it('declares every code once with a known severity and scope', () => {
    const severities = ['error', 'warning', 'info'];
    const entries = Object.entries(ISSUE_REGISTRY);
    expect(entries.length).toBeGreaterThan(0);
    for (const [code, definition] of entries) {
      expect(code).toMatch(/^(color|coverage|ink|trap)\./);
      expect(severities).toContain(definition.severity);
      expect(ISSUE_SCOPES).toContain(definition.scope);
      expect(code.startsWith(`${definition.scope}.`)).toBe(true);
    }
  });

  it('creates an issue carrying the registry severity and scope', () => {
    const issue = createIssue('ink.total_warning_exceeded', 'advisory');
    expect(issue.severity).toBe('warning');
    expect(issue.scope).toBe('ink');
    expect(issue.code).toBe('ink.total_warning_exceeded');
  });

  it('refuses a code that was never registered', () => {
    expect(() => createIssue('color.not_registered' as IssueCode, 'nope')).toThrow(
      /Unregistered color issue code/,
    );
  });

  it('rejects an outcome when any issue is an error', () => {
    expect(resolveOutcomeStatus([])).toBe('completed');
    expect(resolveOutcomeStatus([{ severity: 'info' }, { severity: 'warning' }])).toBe('completed');
    expect(resolveOutcomeStatus([{ severity: 'warning' }, { severity: 'error' }])).toBe('rejected');
  });

  it('keeps diagnostic context JSON-safe and drops nothing', () => {
    const issue = createIssue('color.invalid_value', 'bad', {
      offendingValue: { nested: [1, Number.NaN] },
      expected: 'an object',
      details: { ratio: 0.5 },
    });
    expect(issue.context.offendingValue).toEqual({ nested: [1, 'NaN'] });
    expect(issue.context.details).toEqual({ ratio: 0.5 });
  });
});

describe('public contract vocabulary', () => {
  it('exposes the v2 color space vocabulary', () => {
    expect(COLOR_SPACES).toEqual(['rgb', 'cmyk', 'spot', 'xyz', 'lab', 'lch', 'hsb']);
    expect(COLOR_SPACES).not.toContain('rgb-extended');
    expect(COLOR_ENGINE_VERSION).toBe('2');
  });

  it('exposes historical, transfer, primitive and composite transform ids', () => {
    expect(COLOR_TRANSFORM_IDS).toEqual([
      'identity',
      'device-rgb-cmyk',
      'srgb-decode',
      'srgb-encode',
      'srgb-xyz',
      'xyz-srgb',
      'xyz-lab',
      'lab-xyz',
      'lab-lch',
      'lch-lab',
      'rgb-hsb',
      'hsb-rgb',
      'srgb-xyz-lab',
      'lab-xyz-srgb',
      'srgb-xyz-lab-lch',
      'lch-lab-xyz-srgb',
      'lch-lab-xyz-srgb-hsb',
      'hsb-srgb-xyz-lab-lch',
      'xyz-srgb-hsb',
      'hsb-srgb-xyz',
    ]);
    expect(SRGB_DECODE_TRANSFORM).toEqual({
      id: 'srgb-decode',
      version: '2',
      colorimetry: 'colorimetric',
      icc: false,
    });
    expect(SRGB_ENCODE_TRANSFORM).toEqual({
      id: 'srgb-encode',
      version: '2',
      colorimetry: 'colorimetric',
      icc: false,
    });
  });

  it('keeps the gamut diagnostics in the color registry', () => {
    expect(ISSUE_REGISTRY).toHaveProperty('color.gamut_exceeded', {
      severity: 'warning',
      scope: 'color',
    });
    expect(ISSUE_REGISTRY).toHaveProperty('color.gamut_policy_required', {
      severity: 'error',
      scope: 'color',
    });
    expect(ISSUE_REGISTRY).toHaveProperty('color.gamut_clipped', {
      severity: 'warning',
      scope: 'color',
    });
    expect(ISSUE_REGISTRY).toHaveProperty('color.gamut_preserved', {
      severity: 'warning',
      scope: 'color',
    });
    expect(ISSUE_REGISTRY).not.toHaveProperty('color.tristimulus_negative');
  });

  it('exposes ink kinds, trap operations and trap sides', () => {
    expect(INK_KINDS).toEqual(['process', 'spot']);
    expect(TRAP_OPERATIONS).toEqual(['expand', 'choke']);
    expect(TRAP_SIDES).toEqual(['left', 'right']);
  });

  it('exports every public operation from the barrel', () => {
    expect(typeof color.convertColor).toBe('function');
    expect(typeof color.validateColorValue).toBe('function');
    expect(typeof color.computeInkCoverage).toBe('function');
    expect(typeof color.evaluateInkLimits).toBe('function');
    expect(typeof color.computeTrapOffset).toBe('function');
  });
});

describe('engine purity of the color module', () => {
  const files = readdirSync(ENGINE_DIR, { recursive: true, encoding: 'utf8' })
    .filter((entry) => entry.endsWith('.ts'))
    .map((entry) => path.join(ENGINE_DIR, entry));

  it('finds the sources it claims to check', () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it('never depends on the sibling halftone engine', () => {
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      expect(source).not.toMatch(/engines\/halftone/);
    }
  });

  it('never reaches for the host, DOM, I/O or ambient state', () => {
    const forbidden = [
      /from ['"]photoshop['"]/,
      /from ['"]uxp['"]/,
      /\bwindow\s*\./,
      /\bdocument\s*\./,
      /\bfetch\s*\(/,
      /\bprocess\s*\./,
      /\bDate\s*\.\s*now\b/,
      /\bMath\s*\.\s*random\b/,
      /\bimport\s*\(\s*['"]/,
    ];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const pattern of forbidden) {
        expect({ file, pattern: String(pattern), match: pattern.test(source) }).toEqual({
          file,
          pattern: String(pattern),
          match: false,
        });
      }
    }
  });
});
