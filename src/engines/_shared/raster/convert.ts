/**
 * Explicit surface conversion. Nothing here is implicit: a caller names the
 * target format and layout, and the source is never mutated.
 *
 * Conversion is the declared clamping boundary. An f32 sample outside `[0,1]`
 * is clamped here when the target is an integer format; the clamp is never
 * hidden inside a validation guard. A conversion from f32 to f32 is not a
 * conversion of values, only of layout, and copies samples verbatim.
 */
import {
  createRasterSurface,
  readNormalized,
  readSample,
  writeNormalized,
  writeSample,
} from './surface';
import type { RasterSurface, SampleFormat, SampleLayout, SurfaceResult } from './surface';

export interface ConversionTarget {
  readonly format: SampleFormat;
  readonly layout: SampleLayout;
}

export function convertSurface(source: RasterSurface, target: ConversionTarget): SurfaceResult {
  const format = target?.format;
  const layout = target?.layout;
  const length = source.width * source.height * source.channels;

  const buffer =
    format === 'u8'
      ? new Uint8Array(length)
      : format === 'u16'
        ? new Uint16Array(length)
        : format === 'f32'
          ? new Float32Array(length)
          : new Uint8Array(0);

  const created = createRasterSurface({
    width: source.width,
    height: source.height,
    channels: source.channels,
    format,
    layout,
    data: buffer,
  });
  if (!created.ok) return created;

  const losslessF32 = source.format === 'f32' && created.surface.format === 'f32';
  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      for (let channel = 0; channel < source.channels; channel += 1) {
        if (losslessF32) {
          writeSample(created.surface, x, y, channel, readSample(source, x, y, channel));
        } else {
          writeNormalized(created.surface, x, y, channel, readNormalized(source, x, y, channel));
        }
      }
    }
  }
  return created;
}
