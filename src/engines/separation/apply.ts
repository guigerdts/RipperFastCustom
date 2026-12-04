/**
 * Applies a caller-resolved separation profile to a canonical surface.
 *
 * Every colour transform, coverage calculation, ink-limit evaluation and
 * morphological operation is delegated to its owning engine. No profile is
 * invented, no ICC is claimed and no input is mutated.
 */
import { isFiniteNumber } from '../_shared/numeric/guards';
import { emitOperation, type OperationProgress } from '../_shared/progress';
import { createRasterSurface, readNormalized, type RasterSurface } from '../_shared/raster/surface';
import { computeInkCoverage } from '../color/coverage';
import type { InkCoverageReport, InkCoverageSample } from '../color/contracts/coverage';
import type { CmykColor, RgbColor } from '../color/contracts/color';
import type { Issue } from '../color/contracts/issue';
import type { InkKind } from '../color/contracts/coverage';
import type { InkLimitDeclaration, InkLimitEvaluation } from '../color/contracts/limits';
import { evaluateInkLimits } from '../color/limits';
import type { ResourceLimits } from '../pipeline/contracts/stage';
import {
  quantisePlane,
  channelCoverage,
  knockoutCoverage,
  knockoutTargets,
  whiteCoverage,
  type PlaneData,
} from './channels';
import {
  separationIssue,
  type SeparationIssue,
  type SeparationIssueCode,
  type SeparationParams,
  type SeparatedPlane,
  type SeparationTransform,
  type TrapRecord,
} from './contracts';
import { separateDeviceCmyk } from './device';
import { applyTrapping } from './trapping';

export interface SeparationOptions {
  readonly limits?: ResourceLimits;
  readonly cancelled?: () => boolean;
}

export interface SeparationSuccess {
  readonly status: 'applied';
  readonly planes: readonly SeparatedPlane[];
  readonly coverage: InkCoverageReport;
  readonly limits: InkLimitEvaluation | null;
  readonly transforms: readonly SeparationTransform[];
  readonly traps: readonly TrapRecord[];
  readonly issues: readonly SeparationIssue[];
}

export type SeparationResult =
  SeparationSuccess | { readonly status: 'rejected'; readonly issues: readonly SeparationIssue[] };

function rejected(code: SeparationIssueCode, message: string, operation: string): SeparationResult {
  return { status: 'rejected', issues: [separationIssue(code, message, { operation })] };
}

function fromColorIssue(
  issue: Issue,
  operation: string,
  code: SeparationIssueCode,
): SeparationIssue {
  return separationIssue(code, issue.message, {
    offendingValue: issue.context.offendingValue,
    expected: issue.context.expected,
    parameter: issue.context.parameter,
    details: { operation, colorCode: issue.code, ...(issue.context.details ?? {}) },
  });
}

function bytesPerSample(format: SeparationParams['planeFormat']): number {
  return format === 'u8' ? 1 : format === 'u16' ? 2 : 4;
}

interface WorkingPlane {
  readonly id: string;
  readonly inkName: string;
  readonly kind: InkKind;
  readonly values: Float64Array;
}

/** Fixed order: device channels → white → underbase → knockout → trapping. */
export function applySeparation(
  input: unknown,
  params: SeparationParams,
  options?: SeparationOptions,
  onOperation?: OperationProgress,
): SeparationResult {
  const created = createRasterSurface(input);
  if (!created.ok)
    return rejected('separation.invalid_surface', 'Separation needs a valid surface.', 'surface');
  const source: RasterSurface = created.surface;
  if (source.channels < 3) {
    return rejected(
      'separation.invalid_surface',
      'Separation needs at least three RGB channels.',
      'surface',
    );
  }

  const pixels = source.width * source.height;
  const planeCount =
    params.profile.channels.length +
    (params.whiteInk?.enabled === true ? 1 : 0) +
    (params.underbase?.enabled === true ? 1 : 0);
  if (options?.limits !== undefined) {
    const { maxPixels, maxMemoryBytes } = options.limits;
    const bytes = pixels * planeCount * bytesPerSample(params.planeFormat);
    if (
      !isFiniteNumber(maxPixels) ||
      !isFiniteNumber(maxMemoryBytes) ||
      pixels > maxPixels ||
      bytes > maxMemoryBytes
    ) {
      return rejected(
        'separation.limit_exceeded',
        'Separation resource estimate exceeds the declared limits.',
        'resources',
      );
    }
  }
  if (options?.cancelled?.() === true) {
    return rejected('separation.cancelled', 'Separation cancelled.', 'cancellation');
  }

  const planes: WorkingPlane[] = params.profile.channels.map((channel) => ({
    id: channel.id,
    inkName: channel.inkName,
    kind: channel.kind,
    values: new Float64Array(pixels),
  }));

  const whiteId = 'white';
  const underbaseId = 'underbase';
  if (params.whiteInk?.enabled === true) {
    planes.push({ id: whiteId, inkName: 'white', kind: 'spot', values: new Float64Array(pixels) });
  }
  if (params.underbase?.enabled === true) {
    planes.push({
      id: underbaseId,
      inkName: 'white-underbase',
      kind: 'spot',
      values: new Float64Array(pixels),
    });
  }

  const processSum = new Float64Array(pixels);
  const transforms: SeparationTransform[] = [];
  emitOperation(onOperation, 'channels', 0);
  if (params.whiteInk?.enabled === true) emitOperation(onOperation, 'white', 0);
  if (params.underbase?.enabled === true) emitOperation(onOperation, 'underbase', 0);

  for (let y = 0; y < source.height; y += 1) {
    if (options?.cancelled?.() === true) {
      return rejected('separation.cancelled', 'Separation cancelled.', 'cancellation');
    }
    for (let x = 0; x < source.width; x += 1) {
      const index = y * source.width + x;
      const rgb: RgbColor = {
        space: 'rgb',
        r: readNormalized(source, x, y, 0),
        g: readNormalized(source, x, y, 1),
        b: readNormalized(source, x, y, 2),
      };
      const cmykValue = separateDeviceCmyk(rgb);
      const cmyk: CmykColor = {
        space: 'cmyk',
        c: cmykValue.c,
        m: cmykValue.m,
        y: cmykValue.y,
        k: cmykValue.k,
      };
      if (transforms.length === 0) transforms.push(cmykValue.transform);

      const byChannel: Record<string, number> = {};
      for (let channelIndex = 0; channelIndex < params.profile.channels.length; channelIndex += 1) {
        const descriptor = params.profile.channels[channelIndex];
        const plane = planes[channelIndex];
        if (descriptor === undefined || plane === undefined) continue;
        const value = channelCoverage(descriptor.source, rgb, cmyk);
        byChannel[descriptor.id] = value;
        plane.values[index] = value;
        if (descriptor.kind === 'process') processSum[index] = (processSum[index] ?? 0) + value;
      }

      if (params.whiteInk?.enabled === true) {
        const white = findPlane(planes, whiteId);
        if (white !== undefined) {
          const alpha = source.channels === 4 ? readNormalized(source, x, y, 3) : 1;
          white.values[index] = whiteCoverage(params.whiteInk, byChannel, alpha);
        }
      }
      if (params.underbase?.enabled === true) {
        const underbase = findPlane(planes, underbaseId);
        const white = findPlane(planes, whiteId);
        if (underbase !== undefined && white !== undefined)
          underbase.values[index] = white.values[index] ?? 0;
      }
    }
  }

  emitOperation(onOperation, 'channels', 1);
  if (params.whiteInk?.enabled === true) emitOperation(onOperation, 'white', 1);
  if (params.underbase?.enabled === true) emitOperation(onOperation, 'underbase', 1);

  if (params.knockout?.enabled === true) {
    emitOperation(onOperation, 'knockout', 0);
    for (const id of knockoutTargets(params)) {
      if (options?.cancelled?.() === true) {
        return rejected('separation.cancelled', 'Separation cancelled.', 'cancellation');
      }
      const plane = findPlane(planes, id);
      if (plane === undefined) continue;
      for (let index = 0; index < plane.values.length; index += 1) {
        plane.values[index] = knockoutCoverage(plane.values[index] ?? 0, processSum[index] ?? 0);
      }
    }
  }

  if (params.knockout?.enabled === true) emitOperation(onOperation, 'knockout', 1);

  const traps: TrapRecord[] = [];
  if (params.trapping !== null) {
    emitOperation(onOperation, 'trapping', 0);
    const plane = findPlane(planes, params.trapping.channelId);
    if (plane === undefined) {
      return rejected(
        'separation.invalid_params',
        'Trapping names an undeclared channel.',
        'trapping',
      );
    }
    try {
      const outcome = applyTrapping(plane.values, source.width, source.height, params.trapping);
      replaceValues(plane, outcome.values);
      traps.push(outcome.record);
    } catch (error) {
      return rejected('separation.invalid_params', (error as Error).message, 'trapping');
    }
  }

  if (params.trapping !== null) emitOperation(onOperation, 'trapping', 1);

  emitOperation(onOperation, 'coverage-limits', 0);
  const samples: InkCoverageSample[] = planes.map((plane) => ({
    channelId: plane.id,
    inkName: plane.inkName,
    kind: plane.kind,
    coverage: mean(plane.values),
  }));
  const coverageResult = computeInkCoverage(samples);
  if (coverageResult.status !== 'computed') {
    return {
      status: 'rejected',
      issues: coverageResult.issues.map((issue) =>
        fromColorIssue(issue, 'coverage', 'separation.invalid_params'),
      ),
    };
  }

  let limitsResult: InkLimitEvaluation | null = null;
  if (params.limits !== null) {
    const evaluated = evaluateInkLimits(
      coverageResult.report,
      params.limits as InkLimitDeclaration,
    );
    if (evaluated.status === 'rejected') {
      return {
        status: 'rejected',
        issues: evaluated.issues.map((issue) =>
          fromColorIssue(issue, 'limits', 'separation.invalid_params'),
        ),
      };
    }
    if (evaluated.status === 'violated') {
      return {
        status: 'rejected',
        issues: evaluated.issues.map((issue) =>
          fromColorIssue(issue, 'limits', 'separation.ink_limit'),
        ),
      };
    }
    limitsResult = evaluated.evaluation;
  }

  const output: SeparatedPlane[] = planes.map((plane) => ({
    id: plane.id,
    inkName: plane.inkName,
    kind: plane.kind,
    width: source.width,
    height: source.height,
    format: params.planeFormat,
    data: quantisePlane(plane.values, params.planeFormat) as PlaneData,
  }));

  emitOperation(onOperation, 'coverage-limits', 1);
  return {
    status: 'applied',
    planes: output,
    coverage: coverageResult.report,
    limits: limitsResult,
    transforms,
    traps,
    issues: [],
  };
}

function findPlane(planes: readonly WorkingPlane[], id: string): WorkingPlane | undefined {
  return planes.find((plane) => plane.id === id);
}

function replaceValues(plane: WorkingPlane, values: Float64Array): void {
  for (let index = 0; index < plane.values.length; index += 1)
    plane.values[index] = values[index] ?? 0;
}

function mean(values: Float64Array): number {
  if (values.length === 0) return 0;
  let total = 0;
  for (const value of values) total += value ?? 0;
  return total / values.length;
}
