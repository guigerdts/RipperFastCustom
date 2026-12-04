/**
 * CIELAB colour difference.
 *
 * ΔE76 is the first and only metric in this slice. ΔE2000 is deliberately out
 * of scope. `Math.hypot` keeps the result non-negative and avoids premature
 * rounding; no gamut policy or clamping is involved.
 */
import type { Issue } from '../contracts/issue';
import { parseLab } from './lab';

export type DeltaEResult =
  | { readonly status: 'computed'; readonly value: number; readonly issues: readonly Issue[] }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };

/** Euclidean distance between two valid CIELAB values. */
export function deltaE76(first: unknown, second: unknown): DeltaEResult {
  const a = parseLab(first);
  const b = parseLab(second);
  if (!a.ok || !b.ok) {
    const issues: Issue[] = [...(!a.ok ? a.issues : []), ...(!b.ok ? b.issues : [])];
    return { status: 'rejected', issues };
  }

  return {
    status: 'computed',
    value: Math.hypot(a.value.l - b.value.l, a.value.a - b.value.a, a.value.b - b.value.b),
    issues: [],
  };
}
