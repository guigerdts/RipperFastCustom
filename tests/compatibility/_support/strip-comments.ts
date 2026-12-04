/**
 * Blanks comments while preserving every other character, the total length and
 * every line break, so a detector can ignore prose without losing the exact
 * line and column of a real offender.
 *
 * Comment ranges come from the TypeScript parser, not from character
 * heuristics: regex literals, URLs inside strings, template literals and
 * `${...}` expressions are therefore classified by the language grammar and
 * executable code is never blanked.
 *
 * Residual limitation (documented, not papered over with a heuristic):
 * literals are deliberately NOT masked. Text such as `'window.alert'` inside
 * a string or regex still matches a textual detector. That is a known false
 * positive, accepted because masking literals would hide executable code.
 * A source file with syntax errors may yield incomplete comment ranges;
 * engine sources parsed by the boundary test are valid TypeScript.
 */
import ts from 'typescript';

export function stripComments(source: string): string {
  const out = source.split('');
  const sourceFile = ts.createSourceFile(
    'source.ts',
    source,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TS,
  );
  const seen = new Set<string>();

  const blank = (from: number, to: number): void => {
    for (let i = from; i < to; i += 1) {
      if (out[i] !== '\n' && out[i] !== '\r') out[i] = ' ';
    }
  };

  const collect = (ranges: readonly ts.CommentRange[] | undefined): void => {
    for (const range of ranges ?? []) {
      const key = `${range.pos}:${range.end}`;
      if (seen.has(key)) continue;
      seen.add(key);
      blank(range.pos, range.end);
    }
  };

  const visit = (node: ts.Node): void => {
    collect(ts.getLeadingCommentRanges(source, node.pos));
    collect(ts.getTrailingCommentRanges(source, node.end));
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return out.join('');
}
