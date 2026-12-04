/** Ordered composition of validated preparation operations. */
import { asRecord } from '../_shared/numeric/guards';
import { emitOperation, type OperationProgress } from '../_shared/progress';
import { createRasterSurface, type RasterSurface } from '../_shared/raster/surface';
import type { PreparationParams, PrepResult } from './contracts/operations';
import { prepIssue, type PrepIssue } from './contracts/issue';
import { parseAlpha, cleanupAlpha } from './alpha';
import { applyCurves, parseCurves } from './curves';
import { applyLevels, parseLevels } from './levels';
import { applyBackgroundRemoval, parseCleanup, parseSelection } from './selection';

export type ParsedPreparation =
  { ok: true; value: PreparationParams } | { ok: false; issues: readonly PrepIssue[] };

export function validatePreparationParams(value: unknown): ParsedPreparation {
  const record = asRecord(value);
  if (record === undefined) {
    return {
      ok: false,
      issues: [
        prepIssue('prep.invalid_params', 'Preparation params must be an object.', {
          operation: 'preparation',
        }),
      ],
    };
  }
  const issues: PrepIssue[] = [];

  if (record.levels !== undefined && record.levels !== null) {
    const parsed = parseLevels(record.levels);
    if (!parsed.ok) issues.push(...parsed.issues);
  }
  if (record.curves !== undefined && record.curves !== null) {
    const parsed = parseCurves(record.curves);
    if (!parsed.ok) issues.push(...parsed.issues);
  }
  if (record.tonalRange !== undefined && record.tonalRange !== null) {
    issues.push(
      prepIssue('prep.invalid_params', 'tonalRange is not implemented in I3.2.', {
        operation: 'tonalRange',
      }),
    );
  }
  if (record.selection !== undefined && record.selection !== null) {
    const parsed = parseSelection(record.selection);
    if (!parsed.ok) issues.push(...parsed.issues);
    if (record.cleanup === undefined || record.cleanup === null) {
      issues.push(
        prepIssue(
          'prep.selection_invalid',
          'Selection requires explicit morphological cleanup in I3.2.',
          { operation: 'cleanup' },
        ),
      );
    } else {
      const cleanup = parseCleanup(record.cleanup);
      if (!cleanup.ok) issues.push(...cleanup.issues);
    }
  }
  if (record.alpha !== undefined && record.alpha !== null) {
    const parsed = parseAlpha(record.alpha);
    if (!parsed.ok) issues.push(...parsed.issues);
  }
  if (issues.length > 0) return { ok: false, issues };

  return {
    ok: true,
    value: {
      ...(record.levels === undefined || record.levels === null
        ? {}
        : { levels: record.levels as PreparationParams['levels'] }),
      ...(record.curves === undefined || record.curves === null
        ? {}
        : { curves: record.curves as PreparationParams['curves'] }),
      ...(record.selection === undefined || record.selection === null
        ? {}
        : { selection: record.selection as PreparationParams['selection'] }),
      ...(record.cleanup === undefined || record.cleanup === null
        ? {}
        : { cleanup: record.cleanup as PreparationParams['cleanup'] }),
      ...(record.alpha === undefined || record.alpha === null
        ? {}
        : { alpha: record.alpha as PreparationParams['alpha'] }),
    },
  };
}

function validSurface(value: unknown): RasterSurface | null {
  const created = createRasterSurface(value);
  return created.ok ? created.surface : null;
}

/** Applies preparation operations in canonical order to a NEW surface. */
export function applyPreparation(
  surface: unknown,
  paramsInput: unknown,
  onOperation?: OperationProgress,
): PrepResult {
  const parsed = validatePreparationParams(paramsInput);
  if (!parsed.ok) return { status: 'rejected', issues: parsed.issues };
  const input = validSurface(surface);
  if (input === null) {
    return {
      status: 'rejected',
      issues: [
        prepIssue('prep.invalid_surface', 'Preparation needs a valid surface.', {
          operation: 'preparation',
        }),
      ],
    };
  }

  let current: RasterSurface = input;
  const p = parsed.value;

  if (p.levels !== undefined && p.levels !== null) {
    emitOperation(onOperation, 'levels', 0);
    const result = applyLevels(current, p.levels);
    if (result.status !== 'applied') return result;
    current = result.surface;
    emitOperation(onOperation, 'levels', 1);
  }
  if (p.curves !== undefined && p.curves !== null) {
    emitOperation(onOperation, 'curves', 0);
    const result = applyCurves(current, p.curves);
    if (result.status !== 'applied') return result;
    current = result.surface;
    emitOperation(onOperation, 'curves', 1);
  }
  if (
    p.selection !== undefined &&
    p.selection !== null &&
    p.cleanup !== undefined &&
    p.cleanup !== null
  ) {
    emitOperation(onOperation, 'selection', 0);
    const result = applyBackgroundRemoval(current, { selection: p.selection, cleanup: p.cleanup });
    if (result.status !== 'applied') return result;
    current = result.surface;
    emitOperation(onOperation, 'selection', 1);
  }
  if (p.alpha !== undefined && p.alpha !== null) {
    emitOperation(onOperation, 'alpha', 0);
    const result = cleanupAlpha(current, p.alpha);
    if (result.status !== 'applied') return result;
    current = result.surface;
    emitOperation(onOperation, 'alpha', 1);
  }

  return { status: 'applied', surface: current, issues: [] };
}
