import { describe, expect, it } from 'vitest';
import { stripComments } from '../../compatibility/_support/strip-comments';

const HOST_GLOBAL = /\b(?:window|document|navigator)\s*\./;
const HOST_IMPORT = /\bfrom\s+['"](?:photoshop|uxp)['"]/;

describe('stripComments', () => {
  it('blanks a line comment that mentions a DOM global', () => {
    const source = 'const a = 1; // there is no document. here\nconst b = 2;';
    const result = stripComments(source);

    const commentStart = source.indexOf('//');
    const lineEnd = source.indexOf('\n');

    expect(result).toHaveLength(source.length);
    expect(result.slice(0, commentStart)).toBe(source.slice(0, commentStart));
    expect(result.slice(commentStart, lineEnd).trim()).toBe('');
    expect(result.slice(lineEnd)).toBe(source.slice(lineEnd));
    expect(HOST_GLOBAL.test(result)).toBe(false);
  });

  it('blanks a multi-line block comment while preserving length and line numbers', () => {
    const source = '/* window. was mentioned\n   on document. too */\nconst value = 1;';
    const result = stripComments(source);

    expect(result).toHaveLength(source.length);
    expect(result.split('\n')).toHaveLength(source.split('\n').length);
    expect(result.indexOf('const value')).toBe(source.indexOf('const value'));
    expect(HOST_GLOBAL.test(result)).toBe(false);
  });

  it('blanks a comment containing a host import phrase', () => {
    const source = "// import thing from 'photoshop' is only prose\nconst x = 1;";

    expect(HOST_IMPORT.test(stripComments(source))).toBe(false);
  });

  it('leaves executable host usage intact so detection still reports it', () => {
    const source = 'const node = document.getElementById("id");';

    expect(stripComments(source)).toBe(source);
    expect(HOST_GLOBAL.test(stripComments(source))).toBe(true);
  });

  it('does not treat a URL inside a string literal as a comment opener', () => {
    const source = "const url = 'https://example.com'; const live = window.name;";
    const result = stripComments(source);

    expect(result).toContain("'https://example.com'");
    expect(HOST_GLOBAL.test(result)).toBe(true);
  });

  it('does not blank string literals, even when they contain host-like prose', () => {
    const source = "const message = 'no document. here';";
    const result = stripComments(source);

    expect(result).toBe(source);
  });

  it('keeps code inside a template expression visible to detection', () => {
    const source = 'const text = `value: ${window.alert}`;';
    const result = stripComments(source);

    expect(result).toBe(source);
    expect(HOST_GLOBAL.test(result)).toBe(true);
  });

  it('blanks a comment inside a template expression but keeps the expression itself', () => {
    const source = 'const text = `value: ${/* document. prose */ 1 + 2}`;';
    const result = stripComments(source);

    expect(result).toContain('value: ${');
    expect(result).toContain('1 + 2}');
    expect(HOST_GLOBAL.test(result)).toBe(false);
  });

  it('is idempotent', () => {
    const source = '// document. prose\nconst x = 1;';
    const once = stripComments(source);

    expect(stripComments(once)).toBe(once);
  });

  it('does not treat an unescaped // inside a regex character class as a comment', () => {
    const source = 'const re = /[//]/; const live = window.name;';
    const result = stripComments(source);

    expect(result).toBe(source);
    expect(HOST_GLOBAL.test(result)).toBe(true);
  });

  it('preserves escaped slashes in a regex literal and following executable code', () => {
    const source = 'const re = /https?:\\/\\//; const live = navigator.clipboard;';
    const result = stripComments(source);

    expect(result).toContain('/https?:\\/\\//');
    expect(HOST_GLOBAL.test(result)).toBe(true);
  });

  it('does not mistake consecutive division operators for a comment', () => {
    const source = 'const value = a / b / c; const live = window.name;';
    const result = stripComments(source);

    expect(result).toBe(source);
    expect(HOST_GLOBAL.test(result)).toBe(true);
  });

  it('keeps a URL in a template literal and an expression after it', () => {
    const source = 'const s = `https://example.com ${window.alert}`;';
    const result = stripComments(source);

    expect(result).toBe(source);
    expect(HOST_GLOBAL.test(result)).toBe(true);
  });

  it('blanks only the comment inside a template expression', () => {
    const source = 'const s = `x ${/* navigator. prose */ 1}`; const live = window.name;';
    const result = stripComments(source);

    expect(result).toContain('1}');
    expect(result).not.toContain('navigator.');
    expect(HOST_GLOBAL.test(result)).toBe(true);
  });

  it('documents the residual limit: literals are not masked, so host-like text in them still matches', () => {
    const source = "const message = 'window.alert is text, not code';";
    const result = stripComments(source);

    expect(result).toBe(source);
    expect(HOST_GLOBAL.test(result)).toBe(true);
  });
});
