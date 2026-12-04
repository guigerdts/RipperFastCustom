/** Monotone piecewise-linear curves. No spline overshoot by construction. */
import { asRecord, isNormalizedValue } from '../_shared/numeric/guards';
import { readNormalized, writeNormalized } from '../_shared/raster/surface';
import { createRasterSurface } from '../_shared/raster/surface';
import type { CurvePoint, CurvesParams, PrepResult } from './contracts/operations';
import { prepIssue, type PrepIssue } from './contracts/issue';
import { createLike } from './surface';

export type ParsedCurves =
  { ok: true; value: CurvesParams } | { ok: false; issues: readonly PrepIssue[] };

export function parseCurves(value: unknown): ParsedCurves {
  const record = asRecord(value);
  const rawPoints = record?.points;
  if (!Array.isArray(rawPoints) || rawPoints.length < 2) {
    return {
      ok: false,
      issues: [
        prepIssue('prep.curves_invalid', 'Curves need at least two control points.', {
          operation: 'curves',
        }),
      ],
    };
  }
  const issues: PrepIssue[] = [];
  const points: CurvePoint[] = [];
  for (let index = 0; index < rawPoints.length; index += 1) {
    const point = asRecord(rawPoints[index]);
    const x = point?.x;
    const y = point?.y;
    if (!isNormalizedValue(x) || !isNormalizedValue(y)) {
      issues.push(
        prepIssue('prep.curves_invalid', 'Curve points must be in [0,1].', {
          operation: 'curves',
          parameter: `points[${index}]`,
          offendingValue: rawPoints[index],
        }),
      );
      continue;
    }
    points.push({ x, y });
  }
  if (issues.length > 0) return { ok: false, issues };

  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    if (
      current === undefined ||
      previous === undefined ||
      current.x <= previous.x ||
      current.y < previous.y
    ) {
      return {
        ok: false,
        issues: [
          prepIssue(
            'prep.curves_invalid',
            'Curve points must increase in x and be non-decreasing in y.',
            { operation: 'curves' },
          ),
        ],
      };
    }
  }
  return { ok: true, value: { points } };
}

function evaluate(points: readonly CurvePoint[], x: number): number {
  for (let index = 1; index < points.length; index += 1) {
    const left = points[index - 1];
    const right = points[index];
    if (left === undefined || right === undefined) continue;
    if (x <= right.x) {
      const span = right.x - left.x;
      if (span === 0) return right.y;
      const fraction = (x - left.x) / span;
      return left.y + fraction * (right.y - left.y);
    }
  }
  return points[points.length - 1]?.y ?? x;
}

export function applyCurves(surface: unknown, paramsInput: unknown): PrepResult {
  const parsed = parseCurves(paramsInput);
  if (!parsed.ok) return { status: 'rejected', issues: parsed.issues };
  const created = createRasterSurface(surface);
  if (!created.ok)
    return {
      status: 'rejected',
      issues: [
        prepIssue('prep.invalid_surface', 'Curves needs a valid surface.', { operation: 'curves' }),
      ],
    };

  const input = created.surface;
  const output = createLike(input);
  for (let y = 0; y < input.height; y += 1) {
    for (let x = 0; x < input.width; x += 1) {
      for (let channel = 0; channel < input.channels; channel += 1) {
        const raw = readNormalized(input, x, y, channel);
        writeNormalized(
          output,
          x,
          y,
          channel,
          channel === 3 ? raw : evaluate(parsed.value.points, raw),
        );
      }
    }
  }
  return { status: 'applied', surface: output, issues: [] };
}
