import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Layout guard for the form controls.
 *
 * UXP does not support the `font` shorthand and ignores the `rows` attribute,
 * so the height of an input has to be stated in the stylesheet. When the
 * declared box is smaller than one line of text plus the vertical padding and
 * borders, the host clips the text vertically.
 *
 * jsdom performs no layout, so these invariants are asserted against the
 * stylesheet itself. This is the only place the defect is observable.
 */

const THEME_CSS = readFileSync(
  path.resolve(process.cwd(), 'src/ui/theme/theme.css'),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

function ruleBody(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, 'u').exec(THEME_CSS);
  if (match === null) throw new Error(`missing CSS rule: ${selector}`);
  return match[1] ?? '';
}

function declarations(selector: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of ruleBody(selector).split(';')) {
    const separator = part.indexOf(':');
    if (separator === -1) continue;
    const name = part.slice(0, separator).trim();
    if (name !== '') map.set(name, part.slice(separator + 1).trim());
  }
  return map;
}

/** Declarations that apply to an element matching every selector, base first. */
function cascade(selectors: readonly string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const selector of selectors) {
    for (const [name, value] of declarations(selector)) map.set(name, value);
  }
  return map;
}

const ROOT = declarations(':root');

function resolve(value: string): string {
  let resolved = value;
  for (let pass = 0; pass < 5; pass += 1) {
    const next = resolved.replace(
      /var\((--[\w-]+)\)/gu,
      (_match, name: string) => ROOT.get(name) ?? '',
    );
    if (next === resolved) break;
    resolved = next;
  }
  return resolved;
}

function pixels(value: string): number {
  const match = /^(-?\d+(?:\.\d+)?)px$/u.exec(resolve(value).trim());
  if (match === null) throw new Error(`expected a px length, received: ${value}`);
  return Number(match[1]);
}

/** Vertical padding of a 1-to-2 value shorthand, both sides. */
function verticalPadding(value: string): number {
  return pixels(resolve(value).split(/\s+/u)[0] ?? '0') * 2;
}

/** Vertical border width of a `width style color` shorthand, both sides. */
function verticalBorder(value: string): number {
  return pixels(resolve(value).split(/\s+/u)[0] ?? '0') * 2;
}

function lineHeight(rule: Map<string, string>): number {
  const size = pixels(rule.get('font-size') ?? '');
  const declared = rule.get('line-height') ?? '';
  const unitless = Number(declared);
  return Number.isFinite(unitless) && unitless > 0 ? size * unitless : pixels(declared);
}

/** Smallest box that fits `lines` lines of text without clipping. */
function requiredHeight(selectors: readonly string[], lines: number): number {
  const rule = cascade(selectors);
  return (
    lineHeight(rule) * lines +
    verticalPadding(rule.get('padding') ?? '0') +
    verticalBorder(rule.get('border') ?? '0')
  );
}

function declaredMinHeight(selectors: readonly string[]): number {
  return pixels(cascade(selectors).get('min-height') ?? '');
}

describe('form control sizing', () => {
  it('declares a single-line box tall enough for one line of text', () => {
    const rule = declarations('.rfc-input');

    expect(rule.has('font')).toBe(false);
    expect(rule.get('box-sizing')).toBe('border-box');
    expect(declaredMinHeight(['.rfc-input'])).toBeGreaterThanOrEqual(
      requiredHeight(['.rfc-input'], 1),
    );
  });

  it('declares a multi-line box tall enough for the three rows it replaces', () => {
    const selectors = ['.rfc-input', 'textarea.rfc-input'];

    expect(declaredMinHeight(selectors)).toBeGreaterThanOrEqual(requiredHeight(selectors, 3));
  });

  it('keeps the taller transfer editor more specific than the shared textarea rule', () => {
    expect(declarations('textarea.rfc-transfer__text').get('min-height')).toBe('120px');
    expect(THEME_CSS).not.toMatch(/^\.rfc-transfer__text\s*\{/mu);
  });
});
