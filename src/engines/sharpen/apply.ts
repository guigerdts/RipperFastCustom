/**
 * Applies halo-controlled unsharp masking to a canonical surface.
 *
 * Colour transfer is delegated to Colour Science, filtering is separable and
 * deterministic, and every sample access uses the shared raster helpers.
 * Alpha is copied verbatim. No input is mutated and no clipping is silent:
 * samples that cannot be represented in the destination are reported.
 */
import { isFiniteNumber } from '../_shared/numeric/guards';
import { emitOperation, type OperationProgress } from '../_shared/progress';
import {
  createRasterSurface,
  readNormalized,
  requiredSurfaceBytes,
  writeNormalized,
  writeSample,
  type RasterSurface,
} from '../_shared/raster/surface';
import { srgbDecode, srgbEncode } from '../color/spaces/srgb';
import type { ResourceLimits } from '../pipeline/contracts/stage';
import { blurPlane } from './blur';
import { sharpeningIssue, type SharpeningIssue, type SharpenParams } from './contracts';
import { haloClamp } from './halo';
import { edgeMask } from './masks';
import { unsharpMask } from './usm';

export type SharpeningResult =
  | {
      readonly status: 'applied';
      readonly surface: RasterSurface;
      readonly issues: readonly SharpeningIssue[];
    }
  | { readonly status: 'rejected'; readonly issues: readonly SharpeningIssue[] };

function rejected(
  code: Parameters<typeof sharpeningIssue>[0],
  message: string,
  operation: string,
): SharpeningResult {
  return { status: 'rejected', issues: [sharpeningIssue(code, message, { operation })] };
}

function copySurface(source: RasterSurface): RasterSurface {
  const data =
    source.format === 'u8'
      ? new Uint8Array(source.data)
      : source.format === 'u16'
        ? new Uint16Array(source.data)
        : new Float32Array(source.data);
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

function decode(value: number, space: SharpenParams['sourceSpace']): number {
  return space === 'srgb' ? srgbDecode(value) : value;
}

function encode(value: number, space: SharpenParams['targetSpace']): number {
  return space === 'srgb' ? srgbEncode(value) : value;
}

/** Fixed order: decode → blur → USM → masks → halo clamp → encode. */
export function applySharpening(
  input: unknown,
  params: SharpenParams,
  limits?: ResourceLimits,
  onOperation?: OperationProgress,
): SharpeningResult {
  const created = createRasterSurface(input);
  if (!created.ok)
    return rejected('sharpening.invalid_surface', 'Sharpening needs a valid surface.', 'surface');
  const source = created.surface;
  if (source.channels < 3) {
    return rejected(
      'sharpening.invalid_surface',
      'Sharpening needs at least three RGB channels.',
      'surface',
    );
  }

  const pixels = source.width * source.height;
  const radius = Math.ceil(params.radiusPx);
  if (limits !== undefined) {
    const workingBytes = 6 * pixels * 8;
    const outputBytes = requiredSurfaceBytes(
      source.width,
      source.height,
      source.channels,
      source.format,
    );
    if (
      !isFiniteNumber(limits.maxPixels) ||
      !isFiniteNumber(limits.maxMemoryBytes) ||
      pixels > limits.maxPixels ||
      outputBytes + workingBytes > limits.maxMemoryBytes ||
      (limits.maxKernelRadius !== undefined && radius > limits.maxKernelRadius)
    ) {
      return rejected(
        'sharpening.limit_exceeded',
        'Sharpening resource estimate exceeds the declared limits.',
        'resources',
      );
    }
  }

  if (params.amount === 0) {
    emitOperation(onOperation, 'identity', 0);
    try {
      const output = copySurface(source);
      emitOperation(onOperation, 'identity', 1);
      return { status: 'applied', surface: output, issues: [] };
    } catch {
      return rejected(
        'sharpening.invalid_surface',
        'Destination surface could not be created.',
        'surface',
      );
    }
  }

  const operations = ['decode', 'blur', 'usm', 'masks', 'halo', 'encode'];
  for (const operation of operations) emitOperation(onOperation, operation, 0);

  const linear: Float64Array[] = [];
  for (let channel = 0; channel < 3; channel += 1) linear.push(new Float64Array(pixels));
  const luminance = new Float64Array(pixels);

  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      const index = y * source.width + x;
      let rgb: readonly [number, number, number];
      try {
        rgb = [
          decode(readNormalized(source, x, y, 0), params.sourceSpace),
          decode(readNormalized(source, x, y, 1), params.sourceSpace),
          decode(readNormalized(source, x, y, 2), params.sourceSpace),
        ];
      } catch {
        return rejected(
          'sharpening.invalid_surface',
          'A source sample cannot be decoded in the declared space.',
          'decode',
        );
      }
      const [red = 0, green = 0, blue = 0] = rgb;
      const channels = linear[0];
      if (channels === undefined) break;
      channels[index] = red;
      const greenPlane = linear[1];
      const bluePlane = linear[2];
      if (greenPlane === undefined || bluePlane === undefined) break;
      greenPlane[index] = green;
      bluePlane[index] = blue;
      luminance[index] = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    }
  }

  const blurred = linear.map((plane) =>
    blurPlane(plane, source.width, source.height, params.radiusPx),
  );

  let output: RasterSurface;
  try {
    output = copySurface(source);
  } catch {
    return rejected(
      'sharpening.invalid_surface',
      'Destination surface could not be created.',
      'surface',
    );
  }

  // The representable domain is part of materialisation: an f32 rgb-linear
  // destination keeps extended values, every other destination is bounded.
  const extended = source.format === 'f32' && params.targetSpace === 'rgb-linear';
  const lowerBound = extended ? Number.NEGATIVE_INFINITY : 0;
  const upperBound = extended ? Number.POSITIVE_INFINITY : 1;

  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      const index = y * source.width + x;
      const mask = edgeMask(luminance, source.width, source.height, x, y, params.edgeProtection);
      for (let channel = 0; channel < 3; channel += 1) {
        const plane = linear[channel];
        const blur = blurred[channel];
        if (plane === undefined || blur === undefined) continue;
        const original = plane[index] ?? 0;
        let sharpened: number;
        try {
          sharpened = unsharpMask(original, blur[index] ?? 0, {
            amount: params.amount,
            threshold: params.threshold,
            noiseProtection: params.noiseProtection,
          });
          sharpened = original + (sharpened - original) * mask;
          sharpened = haloClamp(
            sharpened,
            plane,
            source.width,
            source.height,
            x,
            y,
            params.radiusPx,
            params.haloLimit,
          );
        } catch {
          return rejected(
            'sharpening.invalid_params',
            'Sharpening arithmetic rejected a sample.',
            'sharpen',
          );
        }

        const bounded =
          sharpened < lowerBound ? lowerBound : sharpened > upperBound ? upperBound : sharpened;
        let written: number;
        try {
          written = encode(bounded, params.targetSpace);
        } catch {
          return rejected(
            'sharpening.invalid_params',
            'A sharpened sample cannot be encoded in the declared space.',
            'encode',
          );
        }
        if (source.format === 'f32') writeSample(output, x, y, channel, written);
        else writeNormalized(output, x, y, channel, written);
      }
      // copySurface already carries every non-RGB channel, including alpha,
      // verbatim: it is never decoded, sharpened or re-quantised.
    }
  }

  for (const operation of operations) emitOperation(onOperation, operation, 1);
  return { status: 'applied', surface: output, issues: [] };
}
