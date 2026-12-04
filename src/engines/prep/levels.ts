/**
 * Image levels. Pure device-space algebra over canonical surfaces; this is
 * NOT the halftone ink TRC chain (`halftone/tonal.ts`), which operates on
 * 16-bit ink channels after separation.
 */
import { toJsonValue } from '../_shared/diagnostics/issue';
import { asRecord, clamp01, isFiniteNumber, isNormalizedValue } from '../_shared/numeric/guards';
import { createRasterSurface, readNormalized, writeNormalized } from '../_shared/raster/surface';
import type { LevelsParams, PrepResult } from './contracts/operations';
import { prepIssue, type PrepIssue } from './contracts/issue';
import { createLike } from './surface';

export type ParsedLevels =
  { ok: true; value: LevelsParams } | { ok: false; issues: readonly PrepIssue[] };

const NUMERIC = ['inputBlack', 'inputWhite', 'gamma', 'outputBlack', 'outputWhite'] as const;

export function parseLevels(value: unknown): ParsedLevels {
  const record = asRecord(value);
  if (record === undefined) {
    return {
      ok: false,
      issues: [
        prepIssue('prep.levels_invalid', 'Levels params must be an object.', {
          operation: 'levels',
        }),
      ],
    };
  }
  const issues: PrepIssue[] = [];
  for (const key of NUMERIC) {
    if (!isFiniteNumber(record[key])) {
      issues.push(
        prepIssue('prep.levels_invalid', `Levels.${key} must be finite.`, {
          operation: 'levels',
          parameter: key,
          offendingValue: toJsonValue(record[key]),
        }),
      );
    }
  }
  for (const key of ['shadowLift', 'highlightRolloff'] as const) {
    const raw = record[key];
    if (raw !== undefined && !isNormalizedValue(raw)) {
      issues.push(
        prepIssue('prep.levels_invalid', `Levels.${key} must be in [0,1].`, {
          operation: 'levels',
          parameter: key,
          offendingValue: toJsonValue(raw),
        }),
      );
    }
  }
  if (issues.length > 0) return { ok: false, issues };

  const params: LevelsParams = {
    inputBlack: record.inputBlack as number,
    inputWhite: record.inputWhite as number,
    gamma: record.gamma as number,
    outputBlack: record.outputBlack as number,
    outputWhite: record.outputWhite as number,
    ...(record.shadowLift === undefined ? {} : { shadowLift: record.shadowLift as number }),
    ...(record.highlightRolloff === undefined
      ? {}
      : { highlightRolloff: record.highlightRolloff as number }),
  };
  if (
    params.inputBlack >= params.inputWhite ||
    params.gamma <= 0 ||
    params.outputBlack >= params.outputWhite
  ) {
    return {
      ok: false,
      issues: [
        prepIssue('prep.levels_invalid', 'Invalid levels ordering or gamma.', {
          operation: 'levels',
          offendingValue: toJsonValue(params),
        }),
      ],
    };
  }
  return { ok: true, value: params };
}

/** Applies levels to RGB channels; alpha is copied unchanged. */
export function applyLevels(surface: unknown, paramsInput: unknown): PrepResult {
  const parsed = parseLevels(paramsInput);
  if (!parsed.ok) return { status: 'rejected', issues: parsed.issues };

  const created = createRasterSurface(surface);
  if (!created.ok) {
    return {
      status: 'rejected',
      issues: [
        prepIssue('prep.invalid_surface', 'Levels needs a valid surface.', { operation: 'levels' }),
      ],
    };
  }
  const input = created.surface;
  const output = createLike(input);
  const p = parsed.value;
  const span = p.inputWhite - p.inputBlack;
  const outSpan = p.outputWhite - p.outputBlack;

  for (let y = 0; y < input.height; y += 1) {
    for (let x = 0; x < input.width; x += 1) {
      for (let channel = 0; channel < input.channels; channel += 1) {
        const raw = readNormalized(input, x, y, channel);
        if (channel === 3) {
          writeNormalized(output, x, y, channel, raw);
          continue;
        }
        let value = clamp01((raw - p.inputBlack) / span);
        if (p.shadowLift !== undefined) value += p.shadowLift * (1 - value) ** 2;
        if (p.highlightRolloff !== undefined) value -= p.highlightRolloff * value ** 2;
        value = clamp01(value) ** (1 / p.gamma);
        writeNormalized(output, x, y, channel, p.outputBlack + value * outSpan);
      }
    }
  }
  return { status: 'applied', surface: output, issues: [] };
}
