/**
 * Applies grading operations to a canonical surface.
 *
 * The stage owns ordering and materialisation only. Tone and curve arithmetic
 * lives in `tone.ts`; gradient interpolation delegates every colour conversion
 * to Colour Science. No input is mutated and no buffer is indexed directly.
 */
import { isFiniteNumber } from '../_shared/numeric/guards';
import { emitOperation, type OperationProgress } from '../_shared/progress';
import {
  createRasterSurface,
  readNormalized,
  writeNormalized,
  writeSample,
  type RasterSurface,
} from '../_shared/raster/surface';
import type { ResourceLimits } from '../pipeline/contracts/stage';
import {
  gradingIssue,
  type GradingIssue,
  type GradingIssueCode,
  type GradingParams,
} from './contracts';
import { buildGradientLut } from './gradient';
import { applyGradingCurve, applyTone } from './tone';

export type GradingResult =
  | {
      readonly status: 'applied';
      readonly surface: RasterSurface;
      readonly issues: readonly GradingIssue[];
    }
  | { readonly status: 'rejected'; readonly issues: readonly GradingIssue[] };

function rejected(code: GradingIssueCode, message: string, operation: string): GradingResult {
  return { status: 'rejected', issues: [gradingIssue(code, message, { operation })] };
}

function createOutput(source: RasterSurface): RasterSurface {
  const data =
    source.format === 'u8'
      ? new Uint8Array(source.data.length)
      : source.format === 'u16'
        ? new Uint16Array(source.data.length)
        : new Float32Array(source.data.length);
  const created = createRasterSurface({
    width: source.width,
    height: source.height,
    channels: source.channels,
    format: source.format,
    layout: source.layout,
    data,
  });
  if (!created.ok) throw new Error(created.issues[0]?.message ?? 'invalid surface');
  return created.surface;
}

type Triple = readonly [number, number, number];

function mapTriple(values: Triple, map: (value: number) => number): Triple {
  if (!values.every(isFiniteNumber)) {
    throw new RangeError('Grading encountered a non-finite channel.');
  }
  return [map(values[0] ?? 0), map(values[1] ?? 0), map(values[2] ?? 0)];
}

/** Applies tone → curves → gradient with a fixed, deterministic order. */
export function applyGrading(
  input: unknown,
  params: GradingParams,
  limits?: ResourceLimits,
  onOperation?: OperationProgress,
): GradingResult {
  const created = createRasterSurface(input);
  if (!created.ok)
    return rejected('grading.invalid_surface', 'Grading needs a valid surface.', 'grading');
  const source = created.surface;
  if (source.channels < 3) {
    return rejected(
      'grading.invalid_surface',
      'Grading needs at least three RGB channels.',
      'grading',
    );
  }

  const pixels = source.width * source.height;
  if (
    limits !== undefined &&
    (!Number.isFinite(limits.maxPixels) ||
      !Number.isFinite(limits.maxMemoryBytes) ||
      pixels > limits.maxPixels ||
      source.data.length > limits.maxMemoryBytes)
  ) {
    return rejected(
      'grading.limit_exceeded',
      'Grading resource estimate exceeds the declared limits.',
      'grading',
    );
  }

  let lut: Float32Array | null = null;
  if (params.gradient !== null) {
    try {
      lut = buildGradientLut(params.gradient, params.gradient.resolution);
    } catch (error) {
      return rejected('grading.stop_invalid', (error as Error).message, 'gradient');
    }
  }

  let output: RasterSurface;
  try {
    output = createOutput(source);
  } catch {
    return rejected(
      'grading.invalid_surface',
      'Destination surface could not be created.',
      'grading',
    );
  }

  const operations: string[] = [];
  if (params.tone !== null) operations.push('tone');
  if (params.curves !== null) operations.push('curves');
  if (params.gradient !== null) operations.push('gradient');
  operations.push('materialization');
  for (const operation of operations) emitOperation(onOperation, operation, 0);

  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      let rgb: Triple = [
        readNormalized(source, x, y, 0),
        readNormalized(source, x, y, 1),
        readNormalized(source, x, y, 2),
      ];

      if (params.tone !== null) {
        const tone = params.tone;
        try {
          rgb = mapTriple(rgb, (value) => applyTone(value, tone));
        } catch (error) {
          return rejected('grading.invalid_params', (error as Error).message, 'tone');
        }
      }

      if (params.curves !== null) {
        const curves = params.curves;
        try {
          rgb = mapTriple(rgb, (value) => applyGradingCurve(value, curves));
        } catch (error) {
          return rejected('grading.invalid_params', (error as Error).message, 'curves');
        }
      }

      if (lut !== null) {
        const luminance = 0.2126 * (rgb[0] ?? 0) + 0.7152 * (rgb[1] ?? 0) + 0.0722 * (rgb[2] ?? 0);
        const entries = Math.floor(lut.length / 3);
        const index = Math.min(entries - 1, Math.max(0, Math.round(luminance * (entries - 1))));
        rgb = [lut[index * 3] ?? 0, lut[index * 3 + 1] ?? 0, lut[index * 3 + 2] ?? 0];
      }

      for (let channel = 0; channel < 3; channel += 1) {
        const value = rgb[channel] ?? 0;
        if (source.format === 'f32') writeSample(output, x, y, channel, value);
        else writeNormalized(output, x, y, channel, value);
      }
      if (source.channels === 4) {
        writeNormalized(output, x, y, 3, readNormalized(source, x, y, 3));
      }
    }
  }

  for (const operation of operations) emitOperation(onOperation, operation, 1);
  return { status: 'applied', surface: output, issues: [] };
}
