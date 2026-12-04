/**
 * Colour-range selection and background removal.
 *
 * Selection is product-defined: target colour + tolerance + mask + morphological
 * cleanup. There is NO semantic segmentation here. Colour distance reuses the
 * existing Colour Science conversions rather than reimplementing them.
 */
import { toJsonValue } from '../_shared/diagnostics/issue';
import { asRecord, isFiniteNumber, isNormalizedValue } from '../_shared/numeric/guards';
import {
  createRasterSurface,
  readNormalized,
  writeNormalized,
  writeSample,
  type RasterSurface,
} from '../_shared/raster/surface';
import type { RgbColor } from '../color/contracts/color';
import { rgbToHsb } from '../color/spaces/hsb';
import { xyzToLab } from '../color/spaces/lab';
import { rgbToXyz } from '../color/spaces/xyz';
import { computeOutline, dilateMask, erodeMask } from '../morphology';
import { diskKernel, MAX_KERNEL_RADIUS } from '../morphology/kernels';
import type { Issue as MorphologyIssue } from '../morphology/contracts/issue';
import type { CoveragePlane } from '../morphology/contracts/mask';
import type { CleanupParams, PrepResult, SelectionParams } from './contracts/operations';
import { prepIssue, type PrepIssue } from './contracts/issue';
import { createLike } from './surface';

function readRgb(value: unknown): RgbColor | null {
  const record = asRecord(value);
  if (record?.space !== 'rgb') return null;
  if (![record.r, record.g, record.b].every(isNormalizedValue)) return null;
  return { space: 'rgb', r: record.r as number, g: record.g as number, b: record.b as number };
}

export function parseSelection(
  value: unknown,
): { ok: true; value: SelectionParams } | { ok: false; issues: readonly PrepIssue[] } {
  const record = asRecord(value);
  if (record === undefined) {
    return {
      ok: false,
      issues: [
        prepIssue('prep.selection_invalid', 'Selection params must be an object.', {
          operation: 'selection',
        }),
      ],
    };
  }
  const target = readRgb(record.target);
  if (
    target === null ||
    (record.space !== 'lab' && record.space !== 'hsb') ||
    !isFiniteNumber(record.tolerance) ||
    (record.tolerance as number) < 0
  ) {
    return {
      ok: false,
      issues: [
        prepIssue(
          'prep.selection_invalid',
          'Selection needs a target RGB, a space and a non-negative tolerance.',
          { operation: 'selection' },
        ),
      ],
    };
  }
  return {
    ok: true,
    value: { space: record.space, target, tolerance: record.tolerance as number },
  };
}

function distanceAt(params: SelectionParams, sample: RgbColor): number | null {
  if (params.space === 'lab') {
    const sampleXyz = rgbToXyz(sample);
    const targetXyz = rgbToXyz(params.target);
    if (sampleXyz.status !== 'converted' || targetXyz.status !== 'converted') return null;
    const sampleLab = xyzToLab(sampleXyz.color);
    const targetLab = xyzToLab(targetXyz.color);
    if (sampleLab.status !== 'converted' || targetLab.status !== 'converted') return null;
    return Math.hypot(
      sampleLab.color.l - targetLab.color.l,
      sampleLab.color.a - targetLab.color.a,
      sampleLab.color.b - targetLab.color.b,
    );
  }
  const sampleHsb = rgbToHsb(sample);
  const targetHsb = rgbToHsb(params.target);
  if (sampleHsb.status !== 'converted' || targetHsb.status !== 'converted') return null;
  const dh =
    Math.min(
      Math.abs(sampleHsb.color.h - targetHsb.color.h),
      360 - Math.abs(sampleHsb.color.h - targetHsb.color.h),
    ) / 360;
  return Math.hypot(
    dh,
    sampleHsb.color.s - targetHsb.color.s,
    sampleHsb.color.b - targetHsb.color.b,
  );
}

function maskFor(surface: RasterSurface, params: SelectionParams): RasterSurface | null {
  const created = createRasterSurface({
    width: surface.width,
    height: surface.height,
    channels: 1,
    format: 'u8',
    layout: surface.layout,
    data: new Uint8Array(surface.width * surface.height),
  });
  if (!created.ok) return null;

  for (let y = 0; y < surface.height; y += 1) {
    for (let x = 0; x < surface.width; x += 1) {
      const sample: RgbColor = {
        space: 'rgb',
        r: readNormalized(surface, x, y, 0),
        g: readNormalized(surface, x, y, 1),
        b: readNormalized(surface, x, y, 2),
      };
      const distance = distanceAt(params, sample);
      const selected = distance !== null && distance <= params.tolerance;
      writeSample(created.surface, x, y, 0, selected ? 255 : 0);
    }
  }
  return created.surface;
}

/** Produces a one-channel coverage mask. */
export function applySelection(surface: unknown, paramsInput: unknown): PrepResult {
  const parsed = parseSelection(paramsInput);
  if (!parsed.ok) return { status: 'rejected', issues: parsed.issues };
  const created = createRasterSurface(surface);
  if (!created.ok || created.surface.channels < 3) {
    return {
      status: 'rejected',
      issues: [
        prepIssue('prep.invalid_surface', 'Selection needs an RGB surface.', {
          operation: 'selection',
        }),
      ],
    };
  }
  const mask = maskFor(created.surface, parsed.value);
  if (mask === null) {
    return {
      status: 'rejected',
      issues: [
        prepIssue('prep.selection_invalid', 'Selection mask could not be created.', {
          operation: 'selection',
        }),
      ],
    };
  }
  return { status: 'applied', surface: created.surface, mask, issues: [] };
}

function morphologyIssues(issues: readonly MorphologyIssue[]): readonly PrepIssue[] {
  return issues.map((issue) =>
    prepIssue('prep.cleanup_invalid', issue.message, {
      operation: 'cleanup',
      parameter: issue.context.parameter,
      offendingValue: issue.context.offendingValue,
      details: { code: issue.code },
    }),
  );
}

export function parseCleanup(
  value: unknown,
): { ok: true; value: CleanupParams } | { ok: false; issues: readonly PrepIssue[] } {
  const record = asRecord(value);
  if (
    record === undefined ||
    (record.operation !== 'erode' &&
      record.operation !== 'dilate' &&
      record.operation !== 'outline')
  ) {
    return {
      ok: false,
      issues: [
        prepIssue('prep.cleanup_invalid', 'Cleanup needs erode, dilate or outline.', {
          operation: 'cleanup',
        }),
      ],
    };
  }
  const radius = record.radiusPx;
  if (
    !isFiniteNumber(radius) ||
    !Number.isInteger(radius) ||
    radius < 0 ||
    radius > MAX_KERNEL_RADIUS
  ) {
    return {
      ok: false,
      issues: [
        prepIssue(
          'prep.cleanup_invalid',
          'Cleanup radius must be an integer within the kernel limit.',
          {
            operation: 'cleanup',
            parameter: 'radiusPx',
            offendingValue: toJsonValue(radius),
          },
        ),
      ],
    };
  }
  const outside = record.outside;
  if (outside !== undefined && outside !== 'empty' && outside !== 'full') {
    return {
      ok: false,
      issues: [
        prepIssue('prep.cleanup_invalid', 'Cleanup outside must be empty or full.', {
          operation: 'cleanup',
          parameter: 'outside',
        }),
      ],
    };
  }
  return {
    ok: true,
    value: {
      operation: record.operation,
      radiusPx: radius,
      ...(outside === undefined ? {} : { outside }),
    },
  };
}

/** Selection → mask → morphology cleanup → alpha channel. */
export function applyBackgroundRemoval(surface: unknown, paramsInput: unknown): PrepResult {
  const record = asRecord(paramsInput);
  if (record === undefined) {
    return {
      status: 'rejected',
      issues: [
        prepIssue('prep.selection_invalid', 'Background removal params must be an object.', {
          operation: 'background-removal',
        }),
      ],
    };
  }
  const selection = applySelection(surface, record.selection);
  if (selection.status !== 'applied' || selection.mask === undefined) return selection;
  const cleanup = parseCleanup(record.cleanup);
  if (!cleanup.ok) return { status: 'rejected', issues: cleanup.issues };

  const mask: CoveragePlane = {
    width: selection.mask.width,
    height: selection.mask.height,
    data: selection.mask.data as Uint8Array,
  };
  const kernel = diskKernel(cleanup.value.radiusPx);
  const options =
    cleanup.value.outside === undefined ? undefined : { outside: cleanup.value.outside };
  const cleaned =
    cleanup.value.operation === 'erode'
      ? erodeMask(mask, kernel, options)
      : cleanup.value.operation === 'dilate'
        ? dilateMask(mask, kernel, options)
        : computeOutline(mask, kernel, options);
  if (cleaned.status === 'rejected') {
    return { status: 'rejected', issues: morphologyIssues(cleaned.issues) };
  }

  const created = createRasterSurface(surface);
  if (!created.ok) {
    return {
      status: 'rejected',
      issues: [
        prepIssue('prep.invalid_surface', 'Background removal needs a valid surface.', {
          operation: 'background-removal',
        }),
      ],
    };
  }
  const output = createLike(created.surface, 4);
  for (let y = 0; y < output.height; y += 1) {
    for (let x = 0; x < output.width; x += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        writeNormalized(output, x, y, channel, readNormalized(created.surface, x, y, channel));
      }
      writeNormalized(output, x, y, 3, (cleaned.mask.data[y * output.width + x] ?? 0) / 255);
    }
  }
  return { status: 'applied', surface: output, mask: selection.mask, issues: selection.issues };
}
