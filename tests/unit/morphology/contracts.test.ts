import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as morphology from '../../../src/engines/morphology';
import {
  BOUNDARY_POLICIES,
  ISSUE_REGISTRY,
  ISSUE_SCOPES,
  MAX_KERNEL_RADIUS,
  MORPHOLOGY_OPERATIONS,
  createIssue,
  resolveOutcomeStatus,
  toJsonValue,
  type IssueCode,
} from '../../../src/engines/morphology';

const ENGINE_DIR = path.resolve(process.cwd(), 'src/engines/morphology');

function engineFiles(): string[] {
  return readdirSync(ENGINE_DIR, { recursive: true, encoding: 'utf8' })
    .filter((entry) => entry.endsWith('.ts'))
    .map((entry) => path.join(ENGINE_DIR, entry));
}

describe('issue registry', () => {
  it('declares every code once with a known severity and scope', () => {
    const severities = ['error', 'warning', 'info'];
    const entries = Object.entries(ISSUE_REGISTRY);
    expect(entries.length).toBeGreaterThan(0);
    for (const [code, definition] of entries) {
      expect(severities).toContain(definition.severity);
      expect(ISSUE_SCOPES).toContain(definition.scope);
      expect(code.startsWith(`${definition.scope}.`)).toBe(true);
    }
  });

  it('registers a diagnostic for each declared scope', () => {
    const scopes = new Set(Object.values(ISSUE_REGISTRY).map((entry) => entry.scope));
    for (const scope of ISSUE_SCOPES) expect(scopes.has(scope)).toBe(true);
  });

  it('creates an issue carrying the registry severity and scope', () => {
    const issue = createIssue('kernel.empty', 'no offsets');
    expect(issue.severity).toBe('error');
    expect(issue.scope).toBe('kernel');
    expect(issue.code).toBe('kernel.empty');
  });

  it('refuses a code that was never registered', () => {
    expect(() => createIssue('mask.not_registered' as IssueCode, 'nope')).toThrow(
      /Unregistered morphology issue code/,
    );
  });

  it('rejects an outcome when any issue is an error', () => {
    expect(resolveOutcomeStatus([])).toBe('completed');
    expect(resolveOutcomeStatus([{ severity: 'info' }, { severity: 'warning' }])).toBe('completed');
    expect(resolveOutcomeStatus([{ severity: 'warning' }, { severity: 'error' }])).toBe('rejected');
  });

  it('keeps diagnostic context JSON-safe', () => {
    const issue = createIssue('mask.invalid_data', 'bad', {
      offendingValue: { nested: [1, Number.NaN] },
      expected: 'an object',
      details: { ratio: 0.5 },
    });
    expect(issue.context.offendingValue).toEqual({ nested: [1, 'NaN'] });
    expect(issue.context.details).toEqual({ ratio: 0.5 });
  });

  it('serialises a Uint8Array as a plain number list', () => {
    expect(toJsonValue(new Uint8Array([0, 128, 255]))).toEqual([0, 128, 255]);
  });
});

describe('public contract vocabulary', () => {
  it('exposes the two boundary policies', () => {
    expect(BOUNDARY_POLICIES).toEqual(['empty', 'full']);
  });

  it('exposes the four v1 operations', () => {
    expect(MORPHOLOGY_OPERATIONS).toEqual(['erode', 'dilate', 'outline', 'expand-stroke']);
  });

  it('exposes the issue scopes', () => {
    expect(ISSUE_SCOPES).toEqual(['mask', 'kernel', 'operation', 'stroke']);
  });

  it('publishes a documented kernel radius bound', () => {
    expect(MAX_KERNEL_RADIUS).toBe(256);
  });

  it('exports every public operation from the barrel', () => {
    for (const name of [
      'erodeMask',
      'dilateMask',
      'computeOutline',
      'expandStroke',
      'createKernel',
      'squareKernel',
      'crossKernel',
      'diskKernel',
      'parseKernel',
      'hasOriginOffset',
    ] as const) {
      expect(typeof morphology[name]).toBe('function');
    }
  });
});

describe('engine purity of the morphology module', () => {
  const files = engineFiles();

  it('finds the sources it claims to check', () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it('never depends on a sibling engine', () => {
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      expect(source).not.toMatch(/engines\/(color|halftone|graphics)/);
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
      /\brequire\s*\(\s*['"]/,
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

  it('declares no explicit any', () => {
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      expect({ file, match: /\bas\s+any\b|:\s*any\b|<any>/.test(source) }).toEqual({
        file,
        match: false,
      });
    }
  });
});
